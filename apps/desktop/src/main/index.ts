import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, stat } from "node:fs/promises";
import { createConnection } from "node:net";
import path from "node:path";

import { Command, decodeResponse, type Reply, type Request } from "@chef/protocol";
import { Option, Schema } from "effect";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import WebSocket from "ws";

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

function dataDirectory(): string {
  if (process.env.CHEF_DATA_DIR) return process.env.CHEF_DATA_DIR;

  // Each checkout builds its own daemon; a shared directory would hand its socket to another build.
  return app.isPackaged
    ? app.getPath("userData")
    : path.resolve(app.getAppPath(), "../../.chef-dev");
}

// Concurrent dev runs must not share one Chromium profile either.
if (!app.isPackaged) app.setPath("userData", path.join(dataDirectory(), "electron"));

function connectionState(): { connected: boolean } {
  return { connected: socket?.readyState === WebSocket.OPEN };
}

function publishConnectionState(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed()) {
      window.webContents.send("chef:connection-changed", connectionState());
    }
  }
}

function disconnect(reason: Error): void {
  socket = undefined;

  for (const [id, request] of pending) {
    clearTimeout(request.timer);
    request.reject(reason);
    pending.delete(id);
  }

  publishConnectionState();
}

function connectOnce(): Promise<WebSocket> {
  const address = path.join(dataDirectory(), "daemon.sock");
  const { promise, resolve, reject } = Promise.withResolvers<WebSocket>();
  const client = new WebSocket("ws://localhost/", {
    createConnection: () => createConnection(address),
    handshakeTimeout: 1500,
  });

  let opened = false;
  client.once("open", () => {
    opened = true;
    socket = client;
    publishConnectionState();
    resolve(client);
  });

  client.on("error", (error: Error) => {
    if (!opened) reject(error);
  });

  client.on("close", () => {
    if (!opened) reject(new Error("Local service unavailable"));
    else if (socket === client) disconnect(new Error("Connection to the local service lost"));
  });

  client.on("message", (data, isBinary) => {
    try {
      if (isBinary) throw new Error("Unexpected binary response");
      const response = decodeResponse(JSON.parse(data.toString()));

      if (response.type === "snapshot-changed") {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send("chef:snapshot-changed", response.snapshot);
        }

        return;
      }

      if (response.type === "terminal-event" || response.type === "conversation-event") {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send(`chef:${response.type}`, response.event);
        }

        return;
      }

      if (
        response.type === "snapshot" ||
        response.type === "project-created" ||
        response.type === "agent-account-created" ||
        response.type === "conversation-started"
      ) {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.webContents.isDestroyed())
            window.webContents.send("chef:snapshot-changed", response.snapshot);
        }
      }

      const request = pending.get(response.id);

      if (!request) return;
      pending.delete(response.id);
      clearTimeout(request.timer);
      request.resolve(response);
    } catch {
      // A malformed message invalidates the transport, not just one request.
      client.terminate();
    }
  });

  return promise;
}

function daemonEntry(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, "dist", "index.js")
    : path.resolve(app.getAppPath(), "../daemon/dist/index.js");
}

async function startDaemon(): Promise<void> {
  // A system Node process keeps the daemon independent of the Electron window.
  const child = spawn(process.env.CHEF_NODE_EXECUTABLE || "node", [daemonEntry()], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, CHEF_DATA_DIR: dataDirectory() },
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

// In development a rebuilt daemon must replace the one still running the previous build;
// otherwise the desktop speaks a protocol the old process can't decode.
async function stopStaleDaemon(): Promise<void> {
  if (app.isPackaged) return;
  const lockPath = path.join(dataDirectory(), "daemon.lock");
  const [entry, lock] = await Promise.all([
    stat(daemonEntry()),
    stat(lockPath).catch(() => undefined),
  ]);

  if (!lock || lock.mtimeMs >= entry.mtimeMs) return;
  // Only a listening daemon proves the lock's PID is still a Chef daemon.
  if (!(await daemonListening(path.join(dataDirectory(), "daemon.sock")))) return;
  const pid = Number(await readFile(lockPath, "utf8"));

  if (!Number.isSafeInteger(pid) || pid <= 0) return;
  process.kill(pid, "SIGTERM");
  // Shutdown waits for in-flight clones, so allow more than the startup budget.
  const deadline = Date.now() + 15000;

  while (Date.now() < deadline) {
    const current = await stat(lockPath).catch(() => undefined);

    if (!current || current.ino !== lock.ino) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
  }

  throw new Error("The previous local service didn't stop");
}

async function ensureConnected(): Promise<WebSocket> {
  if (socket?.readyState === WebSocket.OPEN) return socket;
  if (!connecting) {
    connecting = (async () => {
      await stopStaleDaemon();

      try {
        return await connectOnce();
      } catch {
        // Concurrent requests share the same startup through `connecting`.
        await startDaemon();
        const deadline = Date.now() + 8000;
        let lastError: unknown;

        do {
          try {
            return await connectOnce();
          } catch (error) {
            lastError = error;
            await new Promise<void>((resolve) => setTimeout(resolve, 150));
          }
        } while (Date.now() < deadline);

        throw lastError;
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
  const clones =
    command.type === "create-project" || command.type === "attach-repositories"
      ? command.sources.filter((source) => source.type === "clone").length
      : 0;

  // Clone execution is bounded to 120 s; conversation preparation runs after its ack.
  let timeout = 10000;

  if (clones > 0) timeout = 60000 + 120000 * Math.ceil(clones / 3);
  else if (command.type === "forge-repositories") timeout = 30000;
  else if (command.type === "forge-status") timeout = 50000;
  else if (
    command.type === "agent-account-status" ||
    command.type === "start-conversation" ||
    command.type === "send-message" ||
    command.type === "cancel-run"
  )
    timeout = 30000;

  const timer = setTimeout(() => {
    pending.delete(id);
    client.terminate();
    reject(
      new Error(
        command.type === "start-conversation" || command.type === "send-message"
          ? "The local service isn't responding. The conversation may still be running; reconnect and check its transcript before trying again."
          : "The local service isn't responding",
      ),
    );
  }, timeout);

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

function createWindow(): void {
  // Automated runs drive the page over CDP; the window never reaches the screen.
  const hidden = process.env.CHEF_HIDE_WINDOW === "1";
  const window = new BrowserWindow({
    width: 1160,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    show: false,
    backgroundColor: "#f7f6f2",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Painted to memory at full frame rate, so animation frames keep running unseen.
      offscreen: hidden,
    },
  });

  if (hidden) app.dock?.hide();
  else window.once("ready-to-show", () => window.show());

  // Only explicit browser/email schemes leave Chef; renderer navigation always stays denied.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (URL.canParse(url) && ["https:", "http:", "mailto:"].includes(new URL(url).protocol))
      void shell.openExternal(url);

    return { action: "deny" };
  });

  window.webContents.on("will-navigate", (event) => event.preventDefault());

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

const decodeIPCCommand = Schema.decodeUnknownOption(Schema.parseJson(Command));

ipcMain.handle("chef:command", (_event, command: string) => {
  const decoded = decodeIPCCommand(command);

  if (Option.isNone(decoded))
    return {
      id: "",
      type: "error",
      message: "Couldn't process the request. Check the fields and try again.",
    } satisfies Reply;

  return requestDaemon(decoded.value);
});

ipcMain.handle("chef:choose-directory", async (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);

  if (!window) return null;
  const result = await dialog.showOpenDialog(window, {
    title: "Choose a folder",
    buttonLabel: "Choose this folder",
    properties: ["openDirectory", "createDirectory"],
  });

  return result.canceled ? null : (result.filePaths[0] ?? null);
});

void app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => app.quit());
