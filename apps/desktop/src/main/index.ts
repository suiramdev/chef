import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import path from "node:path";
import { promisify } from "node:util";

import {
  Command,
  type DaemonEnvironment,
  decodeCommand,
  decodeResponse,
  isPush,
  protocolVersion,
  type Push,
  type Reply,
  type Request,
  type Snapshot,
} from "@chef/protocol";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  Notification,
  safeStorage,
  session,
  shell,
  systemPreferences,
} from "electron";
import WebSocket from "ws";

import appIcon from "../../assets/chef.png?asset";
import { spawnInBackground } from "./background-process";
import { type CapsLightMode, capsLightSupported, setCapsLight } from "./caps-light";
import { daemonOutdated, helloOutcome, IncompatibleDaemon } from "./hello";
import { PluginHost } from "./plugins";
import { requestTimeout } from "./request-timeout";
import {
  type AddServerRequest,
  decodeAddServer,
  decodeEnabled,
  decodePreviewServer,
  decodeServerId,
  localServerId,
  type PreviewServerRequest,
  type ServerInfo,
  Servers,
} from "./servers";
import { type AppUpdate, startUpdates, type Updates } from "./updates";

const pending = new Map<
  string,
  {
    resolve: (reply: Reply) => void;
    reject: (reason: Error) => void;
    timer: NodeJS.Timeout;
  }
>();

let socket: WebSocket | undefined;
let connecting: Promise<WebSocket> | undefined;
let environment: DaemonEnvironment | null = null;
let incompatible: string | null = null;

function dataDirectory(): string {
  if (process.env.CHEF_DATA_DIR) return process.env.CHEF_DATA_DIR;

  return app.isPackaged
    ? app.getPath("userData")
    : path.resolve(app.getAppPath(), "../../.chef-dev");
}

if (!app.isPackaged) app.setPath("userData", path.join(dataDirectory(), "electron"));

const unixSocketPathLimitBytes = 103;

// SAFETY: macOS caps Unix socket paths at 104 bytes (Linux at 108); a data directory nested deep, like a dev checkout inside a Git worktree, would exceed it, so its socket moves to a short temp path that stays unique per data directory.
function daemonSocketPath(): string {
  const inside = path.join(dataDirectory(), "daemon.sock");

  if (process.platform !== "win32" && Buffer.byteLength(inside) <= unixSocketPathLimitBytes)
    return inside;

  const digest = createHash("sha256").update(path.resolve(dataDirectory())).digest("hex");

  if (process.platform === "win32") return `\\\\.\\pipe\\chef-${digest.slice(0, 16)}`;

  return path.join("/tmp", `chef-${digest.slice(0, 16)}.sock`);
}

type ConnectionState = {
  connected: boolean;
  environment: DaemonEnvironment | null;
  daemonOutdated: boolean;
  incompatible: string | null;
};

function connectionState(): ConnectionState {
  return {
    connected: socket?.readyState === WebSocket.OPEN,
    environment,
    daemonOutdated:
      environment !== null && daemonOutdated(environment.daemonVersion, app.getVersion()),
    incompatible,
  };
}

function broadcast(
  channel: string,
  payload:
    | AppUpdate
    | ConnectionState
    | ReadonlyArray<ServerInfo>
    | { serverId: string; push: Push },
): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed()) window.webContents.send(channel, payload);
  }
}

function publishConnectionState(): void {
  broadcast("chef:connection-changed", connectionState());
  publishServers();
}

function localServer(): ServerInfo {
  const state = connectionState();

  return {
    id: localServerId,
    name: "This computer",
    address: null,
    enabled: true,
    status: state.connected
      ? "connected"
      : incompatible !== null
        ? "incompatible"
        : connecting
          ? "connecting"
          : "offline",
    detail: state.connected ? null : incompatible,
    daemonVersion: environment?.daemonVersion ?? null,
    protocolVersion: environment?.protocolVersion ?? null,
    outdated: state.daemonOutdated,
    admin: true,
  };
}

const tokenVault = {
  available: () =>
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text"),
  seal: (token: string) => safeStorage.encryptString(token).toString("base64"),
  open: (sealed: string) => safeStorage.decryptString(Buffer.from(sealed, "base64")),
};

let servers: Servers | undefined;
let updates: Updates | undefined;
let plugins: PluginHost | undefined;

function serverList(): ReadonlyArray<ServerInfo> {
  return [localServer(), ...(servers?.list() ?? [])];
}

function publishServers(): void {
  broadcast("chef:servers-changed", serverList());
}

function remoteServers(): Servers {
  if (!servers) throw new Error("Chef is still starting. Try again in a moment.");

  return servers;
}

let forwardedRevision = 0;

// SAFETY: a mutating command's snapshot arrives twice, as its reply and as the daemon's broadcast, and a delayed broadcast can trail a newer reply; the renderer gets each revision once and never an older one.
function forwardSnapshot(snapshot: Snapshot): void {
  if (snapshot.revision <= forwardedRevision) return;
  forwardedRevision = snapshot.revision;

  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed())
      window.webContents.send("chef:snapshot-changed", snapshot);
  }
}

const snapshotPushInterval = 200;
let waitingSnapshotPush: string | undefined;
let snapshotPushTimer: NodeJS.Timeout | undefined;
let snapshotPushedAt = Number.NEGATIVE_INFINITY;

// SAFETY: each Thread state change broadcasts the whole snapshot; during bursts only the newest is decoded and forwarded, at most once per interval. Command replies still carry their snapshot immediately.
function receiveSnapshotPush(text: string): void {
  waitingSnapshotPush = text;

  if (snapshotPushTimer) return;
  const wait = snapshotPushedAt + snapshotPushInterval - performance.now();

  if (wait <= 0) forwardSnapshotPush();
  else snapshotPushTimer = setTimeout(forwardSnapshotPush, wait);
}

function forwardSnapshotPush(): void {
  const text = waitingSnapshotPush;

  snapshotPushTimer = undefined;
  waitingSnapshotPush = undefined;

  if (text === undefined) return;
  snapshotPushedAt = performance.now();

  try {
    const response = decodeResponse(JSON.parse(text));

    if (response.type === "snapshot-changed") forwardSnapshot(response.snapshot);
  } catch (error) {
    console.warn(
      "Ignored an unreadable snapshot from the local service:",
      error instanceof Error ? error.message : error,
    );
  }
}

function disconnect(reason: Error): void {
  socket = undefined;
  forwardedRevision = 0;
  clearTimeout(snapshotPushTimer);
  snapshotPushTimer = undefined;
  waitingSnapshotPush = undefined;

  for (const [id, request] of pending) {
    clearTimeout(request.timer);
    request.reject(reason);
    pending.delete(id);
  }

  publishConnectionState();
}

function connectOnce(): Promise<WebSocket> {
  const address = daemonSocketPath();
  const { promise, resolve, reject } = Promise.withResolvers<WebSocket>();
  const client = new WebSocket("ws://localhost/", {
    createConnection: () => createConnection(address),
    handshakeTimeout: 1500,
  });

  const helloId = randomUUID();
  let settled = false;
  const helloTimer = setTimeout(() => {
    fail(new Error("The local service didn't answer hello"));
    client.terminate();
  }, 5000);

  const fail = (reason: Error) => {
    if (settled) return;
    settled = true;
    clearTimeout(helloTimer);
    reject(reason);
  };

  const greeted = (data: string) => {
    const outcome = helloOutcome(data);
    settled = true;
    clearTimeout(helloTimer);

    if (outcome.kind === "incompatible") {
      incompatible = outcome.message;
      environment = null;
      publishConnectionState();
      reject(new IncompatibleDaemon(outcome.message));
      client.close();

      return;
    }

    environment = outcome.environment;
    incompatible = null;
    socket = client;
    forwardedRevision = 0;

    if (connectionState().daemonOutdated)
      console.warn(
        `Chef's local service (${environment?.daemonVersion}) is older than the app (${app.getVersion()}).`,
      );

    publishConnectionState();
    resolve(client);
  };

  client.once("open", () => {
    const hello: Request = {
      id: helloId,
      command: {
        type: "hello",
        protocolVersion,
        client: { kind: "desktop", version: app.getVersion() },
        accepts: ["plugin-event", "plugins-changed"],
      },
    };

    client.send(JSON.stringify(hello));
  });

  client.on("error", fail);

  client.on("close", (code) => {
    if (code === serviceRestart) restartDeadline = Date.now() + restartGraceMs;

    if (!settled) fail(new Error("Local service unavailable"));
    else if (socket === client) {
      disconnect(new Error("Connection to the local service lost"));
      rejoinRestartedDaemon();
    }
  });

  client.on("message", (data, isBinary) => {
    let replyId: string | undefined;

    try {
      if (isBinary) throw new Error("Unexpected binary response");
      const message: unknown = JSON.parse(data.toString());

      replyId = Object(message).id;

      if (!settled && Object(message).id === helloId) {
        greeted(data.toString());

        return;
      }

      if (Object(message).type === "snapshot-changed") {
        receiveSnapshotPush(data.toString());

        return;
      }

      const response = decodeResponse(message);

      if (response.type === "terminal-event" || response.type === "thread-event") {
        const payload =
          response.type === "thread-event"
            ? { threadId: response.threadId, event: response.event }
            : response.event;

        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send(`chef:${response.type}`, payload);
        }

        return;
      }

      if (
        response.type === "pairing-changed" ||
        response.type === "devices-changed" ||
        response.type === "remote-listener-changed"
      ) {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send("chef:remote-access-changed", response);
        }

        return;
      }

      if (response.type === "agent-account-login-changed") {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send("chef:agent-account-login", response.login);
        }

        return;
      }

      if (response.type === "plugin-event") {
        const { plugin, event, data } = response;

        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send("chef:plugin-event", { plugin, event, data });
        }

        return;
      }

      if (response.type === "plugins-changed") {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed()) window.webContents.send("chef:plugins-changed");
        }

        return;
      }

      if (response.type === "ai-review-changed") {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send("chef:ai-review-changed", response.review);
        }

        return;
      }

      if (response.type === "reading-guide-changed") {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send("chef:reading-guide-changed", response.guide);
        }

        return;
      }

      if (isPush(response)) return;

      if (
        response.type === "snapshot" ||
        response.type === "project-created" ||
        response.type === "mission-started"
      )
        forwardSnapshot(response.snapshot);

      settleRequest(response.id, (request) => request.resolve(response));
    } catch (error) {
      const reason =
        error instanceof Error ? error : new Error("Unreadable reply from the local service");

      if (!settled) {
        fail(reason);
        client.terminate();

        return;
      }

      if (replyId === undefined || !settleRequest(replyId, (request) => request.reject(reason)))
        console.warn("Ignored an unreadable message from the local service:", reason.message);
    }
  });

  return promise;
}

function settleRequest(
  id: string,
  settle: (request: { resolve: (reply: Reply) => void; reject: (reason: Error) => void }) => void,
): boolean {
  const request = pending.get(id);

  if (!request) return false;
  pending.delete(id);
  clearTimeout(request.timer);
  settle(request);

  return true;
}

function daemonEntry(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, "dist", "index.js")
    : path.resolve(app.getAppPath(), "../daemon/dist/index.js");
}

function nodeExecutable(): string {
  if (process.env.CHEF_NODE_EXECUTABLE) return process.env.CHEF_NODE_EXECUTABLE;

  const bundled = path.join(
    process.resourcesPath,
    "runtime",
    "bin",
    process.platform === "win32" ? "node.exe" : "node",
  );

  return app.isPackaged && existsSync(bundled) ? bundled : "node";
}

const onboarding = process.env.CHEF_ONBOARDING !== "0";

function desktopLauncher(): NodeJS.ProcessEnv {
  if (process.platform !== "darwin") return {};

  return {
    CHEF_DESKTOP_APP: path.resolve(process.execPath, "../../.."),
    CHEF_DESKTOP_ENTRY: app.isPackaged ? "" : app.getAppPath(),
  };
}

async function startDaemon(): Promise<void> {
  const child = spawnInBackground(nodeExecutable(), [daemonEntry()], {
    env: {
      ...process.env,
      CHEF_DATA_DIR: dataDirectory(),
      CHEF_DAEMON_SOCKET: daemonSocketPath(),
      CHEF_SAFE_MODE: plugins?.safeModeRequested ? "1" : "0",
      CHEF_ONBOARDING: onboarding ? "1" : "0",
      ...desktopLauncher(),
    },
  });

  await once(child, "spawn");
  child.unref();
}

function daemonListening(address: string): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const probe = createConnection(address);
  probe.once("connect", () => {
    probe.destroy();
    resolve(true);
  });

  probe.once("error", () => resolve(false));

  return promise;
}

async function stopStaleDaemon(): Promise<void> {
  if (app.isPackaged) return;
  const [entry, lock] = await Promise.all([
    stat(daemonEntry()),
    stat(path.join(dataDirectory(), "daemon.lock")).catch(() => undefined),
  ]);

  if (lock && lock.mtimeMs < entry.mtimeMs) await stopDaemon();
}

async function endWindowsDaemon(pid: number): Promise<void> {
  await promisify(execFile)("taskkill.exe", ["/pid", String(pid), "/T", "/F"], {
    windowsHide: true,
  }).catch((error: Error) =>
    console.warn("Could not end all of the local service:", error.message),
  );

  const deadline = Date.now() + 15000;

  while (processExists(pid)) {
    if (Date.now() > deadline) throw new Error("The previous local service didn't stop");
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
  }
}

function processExists(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

async function stopDaemon(): Promise<void> {
  const lockPath = path.join(dataDirectory(), "daemon.lock");
  const lock = await stat(lockPath).catch(() => undefined);

  if (!lock) return;
  // SAFETY: only a listening daemon proves the lock's PID is still a Chef daemon; never kill on a stale PID.
  if (!(await daemonListening(daemonSocketPath()))) return;
  const pid = Number(await readFile(lockPath, "utf8"));

  if (!Number.isSafeInteger(pid) || pid <= 0) return;

  if (process.platform === "win32") {
    await endWindowsDaemon(pid);
    await rm(lockPath, { force: true });

    return;
  }

  process.kill(pid, "SIGTERM");
  const deadline = Date.now() + 15000;

  while (Date.now() < deadline) {
    const current = await stat(lockPath).catch(() => undefined);

    if (!current || current.ino !== lock.ino) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
  }

  throw new Error("The previous local service didn't stop");
}

async function connectBefore(deadline: number): Promise<WebSocket> {
  for (;;) {
    try {
      return await connectOnce();
    } catch (error) {
      if (error instanceof IncompatibleDaemon || Date.now() >= deadline) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 150));
    }
  }
}

const serviceRestart = 1012;
const restartGraceMs = 30_000;
let restartDeadline = 0;

function rejoinRestartedDaemon(): void {
  if (connecting || Date.now() >= restartDeadline) return;

  connecting = connectBefore(restartDeadline).finally(() => {
    connecting = undefined;
  });

  connecting.catch((error: Error) =>
    console.warn("The local service didn't come back after its restart:", error.message),
  );
}

async function ensureConnected(): Promise<WebSocket> {
  if (socket?.readyState === WebSocket.OPEN) return socket;
  if (!connecting) {
    connecting = (async () => {
      await stopStaleDaemon();

      try {
        return await connectOnce();
      } catch (error) {
        if (error instanceof IncompatibleDaemon) throw error;
        await startDaemon();

        return await connectBefore(Date.now() + 8000);
      }
    })().finally(() => {
      connecting = undefined;
    });
  }

  return connecting;
}

async function requestDaemon(command: Command): Promise<Reply> {
  const client = await ensureConnected();
  const { promise, resolve, reject } = Promise.withResolvers<Reply>();
  const id = randomUUID();

  // SAFETY: the connection is shared by every request and push, so a timeout fails only this request; a stopped service is detected when its socket closes.
  const timer = setTimeout(() => {
    pending.delete(id);
    reject(
      new Error(
        command.type === "start-mission" || command.type === "send-message"
          ? "The local service isn't responding. The thread may still be running; check its transcript before trying again."
          : "The local service isn't responding",
      ),
    );
  }, requestTimeout(command));

  pending.set(id, { resolve, reject, timer });
  const request: Request = { id, command };
  client.send(JSON.stringify(request), (error) => {
    if (error && pending.delete(id)) {
      clearTimeout(timer);
      reject(error);
    }
  });

  return promise;
}

const titleBarHeight = 40;
const windowButtonHeight = 16;

function windowButtonPosition(zoomFactor: number): Electron.Point {
  return { x: 14, y: Math.round((titleBarHeight * zoomFactor - windowButtonHeight) / 2) };
}

function createWindow(): void {
  const hidden = process.env.CHEF_HIDE_WINDOW === "1";
  const window = new BrowserWindow({
    width: 1160,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#ffffff",
    icon: appIcon,
    titleBarStyle: process.platform === "darwin" ? "hidden" : "default",
    trafficLightPosition: windowButtonPosition(1),
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: onboarding ? [] : ["--chef-no-onboarding"],
      offscreen: hidden,
    },
  });

  if (hidden) app.dock?.hide();
  else window.once("ready-to-show", () => window.show());

  if (process.platform === "darwin") {
    const alignWindowButtons = () =>
      window.setWindowButtonPosition(windowButtonPosition(window.webContents.getZoomFactor()));

    window.webContents.on("did-finish-load", alignWindowButtons);
    window.webContents.ipc.on("chef:zoom-changed", alignWindowButtons);
  }

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (URL.canParse(url) && ["https:", "http:", "mailto:"].includes(new URL(url).protocol))
      void shell.openExternal(url);

    return { action: "deny" };
  });

  window.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning",
      message: "Some files have unsaved changes",
      detail: "They are lost if you leave now. Save them from the Files tab of their mission.",
      buttons: ["Keep editing", "Discard changes"],
      defaultId: 0,
      cancelId: 0,
    });

    if (choice === 1) event.preventDefault();
    else updates?.cancelInstall();
  });

  plugins?.watch(window);
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

ipcMain.handle("chef:command", (_event, command: typeof Command.Encoded) =>
  requestDaemon(decodeCommand(command)),
);

ipcMain.handle(
  "chef:server-command",
  (_event, serverId: string, command: typeof Command.Encoded) => {
    const id = decodeServerId(serverId);
    const decoded = decodeCommand(command);

    return id === localServerId ? requestDaemon(decoded) : remoteServers().request(id, decoded);
  },
);

ipcMain.handle("chef:servers", () => serverList());

ipcMain.handle("chef:preview-server", (_event, input: typeof PreviewServerRequest.Encoded) =>
  remoteServers().preview(decodePreviewServer(input)),
);

ipcMain.handle("chef:add-server", (_event, input: typeof AddServerRequest.Encoded) =>
  remoteServers().add(decodeAddServer(input)),
);

ipcMain.handle("chef:rename-server", (_event, id: string, name: string) =>
  remoteServers().rename(decodeServerId(id), decodeServerId(name)),
);

ipcMain.handle("chef:remove-server", (_event, id: string) =>
  remoteServers().remove(decodeServerId(id)),
);

ipcMain.handle("chef:set-server-enabled", (_event, id: string, enabled: boolean) =>
  remoteServers().setEnabled(decodeServerId(id), decodeEnabled(enabled)),
);

ipcMain.handle("chef:retry-server", async (_event, id: string) => {
  const serverId = decodeServerId(id);

  if (serverId !== localServerId) {
    remoteServers().retry(serverId);

    return;
  }

  await ensureConnected().catch(() => undefined);
});

let lastChosenParent: string | undefined;

ipcMain.handle("chef:connection-state", () => connectionState());

const missionNotifications = new Map<string, Notification>();

ipcMain.on(
  "chef:notify",
  (_event, notification: { missionId: string; title: string; body: string }) => {
    if (!Notification.isSupported()) return;
    const { missionId, title, body } = notification;

    missionNotifications.get(missionId)?.close();

    const native = new Notification({ title, body });

    native.on("click", () => {
      const [window] = BrowserWindow.getAllWindows();

      if (window) {
        if (window.isMinimized()) window.restore();
        app.dock?.show();
        window.show();
        window.focus();

        if (!window.webContents.isDestroyed())
          window.webContents.send("chef:notification-clicked", missionId);
      }
    });

    native.on("close", () => {
      if (missionNotifications.get(missionId) === native) missionNotifications.delete(missionId);
    });

    missionNotifications.set(missionId, native);
    native.show();
  },
);

ipcMain.handle("chef:caps-light-supported", () => capsLightSupported());

ipcMain.on("chef:set-caps-light", (_event, mode: CapsLightMode) => setCapsLight(mode));

ipcMain.handle("chef:show-in-folder", async (_event, input: string) => {
  const target = String(input);

  if (!path.isAbsolute(target)) return false;

  const found = await stat(target).then(
    () => true,
    () => false,
  );

  if (found) shell.showItemInFolder(target);

  return found;
});

ipcMain.handle("chef:choose-directory", async (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);

  if (!window) return null;
  const result = await dialog.showOpenDialog(window, {
    title: "Choose a folder",
    buttonLabel: "Choose this folder",
    defaultPath: lastChosenParent ?? app.getPath("home"),
    properties: ["openDirectory", "createDirectory"],
  });

  const chosen = result.canceled ? null : (result.filePaths[0] ?? null);

  if (chosen) lastChosenParent = path.dirname(chosen);

  return chosen;
});

async function installLinuxDesktopEntryForWaylandIcon(): Promise<void> {
  const desktopName = process.env.CHROME_DESKTOP;

  if (!desktopName) return;

  const id = path.basename(desktopName, ".desktop");
  const dataHome = process.env.XDG_DATA_HOME || path.join(app.getPath("home"), ".local/share");
  const iconPath = path.join(dataHome, "icons/hicolor/512x512/apps", `${id}.png`);
  const exec = app.isPackaged
    ? `"${process.execPath}"`
    : `"${process.execPath}" "${app.getAppPath()}"`;

  await mkdir(path.dirname(iconPath), { recursive: true });
  await writeFile(iconPath, await readFile(appIcon));
  await mkdir(path.join(dataHome, "applications"), { recursive: true });
  await writeFile(
    path.join(dataHome, "applications", desktopName),
    [
      "[Desktop Entry]",
      "Type=Application",
      `Name=${app.isPackaged ? "Chef" : "Chef (dev)"}`,
      `Exec=${exec}`,
      `Icon=${iconPath}`,
      `StartupWMClass=${id}`,
      "Categories=Development;",
      "Terminal=false",
      ...(app.isPackaged ? [] : ["NoDisplay=true"]),
      "",
    ].join("\n"),
  );
}

const windowsAppId = "Chef.Desktop";

async function installWindowsShortcut(): Promise<void> {
  const programs = path.join(
    process.env.APPDATA ?? app.getPath("appData"),
    "Microsoft/Windows/Start Menu/Programs",
  );

  await mkdir(programs, { recursive: true });

  const shortcut = path.join(programs, "Chef.lnk");
  const written = shell.writeShortcutLink(shortcut, existsSync(shortcut) ? "replace" : "create", {
    target: process.execPath,
    cwd: app.getPath("home"),
    appUserModelId: windowsAppId,
  });

  if (!written) throw new Error("Windows refused the shortcut");
}

async function microphoneAllowed(): Promise<boolean> {
  return process.platform !== "darwin" || (await systemPreferences.askForMediaAccess("microphone"));
}

function answerPermissionRequests(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer) => {
    if (permission === "media") void microphoneAllowed().then(answer, () => answer(false));
    else answer(true);
  });
}

void app.whenReady().then(async () => {
  answerPermissionRequests();

  if (!app.isPackaged) app.dock?.setIcon(appIcon);

  if (process.platform === "linux") {
    await installLinuxDesktopEntryForWaylandIcon().catch((error: Error) =>
      console.warn("Could not install the Chef desktop entry:", error.message),
    );
  }

  if (process.platform === "win32" && app.isPackaged) {
    app.setAppUserModelId(windowsAppId);
    await installWindowsShortcut().catch((error: Error) =>
      console.warn("Could not add Chef to the Start menu:", error.message),
    );
  }

  servers = new Servers({
    file: path.join(app.getPath("userData"), "servers.json"),
    appVersion: app.getVersion(),
    vault: tokenVault,
    changed: publishServers,
    pushed: (serverId, push) => broadcast("chef:server-push", { serverId, push }),
  });

  await servers
    .load()
    .catch((error: Error) => console.warn("Could not read the list of servers:", error.message));

  updates = await startUpdates({
    file: path.join(app.getPath("userData"), "updates.json"),
    dataDirectory: dataDirectory(),
    publish: (update) => broadcast("chef:app-update-changed", update),
    stopDaemon: async () => {
      if (environment && !environment.managed) await stopDaemon();
    },
  });

  plugins = new PluginHost({
    marker: path.join(app.getPath("userData"), "plugins-starting"),
    request: requestDaemon,
    window: () => BrowserWindow.getAllWindows()[0],
  });

  plugins.start();

  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => app.quit());

app.on("will-quit", () => servers?.stopAll());
