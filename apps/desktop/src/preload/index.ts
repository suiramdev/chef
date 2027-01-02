import type {
  AgentAccountLogin,
  AiReview,
  DaemonSafeMode,
  InstalledPlugin,
  ReadingGuide,
  TerminalEvent,
} from "@chef/domain";
import type {
  Command,
  CommandScope,
  DaemonEnvironment,
  Push,
  Reply,
  Snapshot,
} from "@chef/protocol";
import { contextBridge, ipcRenderer } from "electron";

import type { AppUpdate, UpdatedRelease } from "../main/updates";

type ConnectionState = {
  connected: boolean;
  environment: DaemonEnvironment | null;
  daemonOutdated: boolean;
  incompatible: string | null;
};

type RemoteAccessPush = Extract<
  Push,
  { type: "pairing-changed" | "devices-changed" | "remote-listener-changed" }
>;

type ThreadPush = Pick<Extract<Push, { type: "thread-event" }>, "threadId" | "event">;

type ServerInfo = {
  readonly id: string;
  readonly name: string;
  readonly address: string | null;
  readonly enabled: boolean;
  readonly status: "connected" | "connecting" | "offline" | "incompatible" | "refused" | "off";
  readonly detail: string | null;
  readonly daemonVersion: string | null;
  readonly protocolVersion: number | null;
  readonly outdated: boolean;
  readonly admin: boolean;
};

type ServerPreview =
  | {
      readonly type: "found";
      readonly url: string;
      readonly name: string;
      readonly machineName: string;
      readonly platform: string;
      readonly scopes: ReadonlyArray<CommandScope>;
      readonly known: boolean;
    }
  | { readonly type: "refused"; readonly field: "code" | "address"; readonly message: string };

type ServerPush = { readonly serverId: string; readonly push: Push };

type InterfacePlugins = {
  readonly safeMode: "requested" | "failed-start" | null;
  readonly daemonSafeMode: DaemonSafeMode | null;
  readonly plugins: ReadonlyArray<InstalledPlugin>;
};

type PluginEvent = Pick<Extract<Push, { type: "plugin-event" }>, "plugin" | "event" | "data">;

type AttentionNotification = {
  missionId: string;
  title: string;
  body: string;
};

function watchZoom(): void {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      ipcRenderer.send("chef:zoom-changed");
      watchZoom();
    },
    { once: true },
  );
}

watchZoom();

contextBridge.exposeInMainWorld("chef", {
  platform: process.platform,
  onboarding: !process.argv.includes("--chef-no-onboarding"),
  request: (command: Command): Promise<Reply> => ipcRenderer.invoke("chef:command", command),
  requestServer: (serverId: string, command: Command): Promise<Reply> =>
    ipcRenderer.invoke("chef:server-command", serverId, command),
  servers: (): Promise<ReadonlyArray<ServerInfo>> => ipcRenderer.invoke("chef:servers"),
  previewServer: (input: {
    address: string;
    code: string;
    netbirdHost?: string;
  }): Promise<ServerPreview> => ipcRenderer.invoke("chef:preview-server", input),
  addServer: (input: {
    address: string;
    code: string;
    name: string;
    netbirdHost?: string;
  }): Promise<ServerInfo> => ipcRenderer.invoke("chef:add-server", input),
  renameServer: (id: string, name: string): Promise<void> =>
    ipcRenderer.invoke("chef:rename-server", id, name),
  removeServer: (id: string): Promise<void> => ipcRenderer.invoke("chef:remove-server", id),
  setServerEnabled: (id: string, enabled: boolean): Promise<void> =>
    ipcRenderer.invoke("chef:set-server-enabled", id, enabled),
  retryServer: (id: string): Promise<void> => ipcRenderer.invoke("chef:retry-server", id),
  onServersChange: (listener: (servers: ReadonlyArray<ServerInfo>) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, servers: ReadonlyArray<ServerInfo>) =>
      listener(servers);

    ipcRenderer.on("chef:servers-changed", handler);

    return () => ipcRenderer.removeListener("chef:servers-changed", handler);
  },
  onServerPush: (listener: (push: ServerPush) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, push: ServerPush) => listener(push);

    ipcRenderer.on("chef:server-push", handler);

    return () => ipcRenderer.removeListener("chef:server-push", handler);
  },
  plugins: (): Promise<InterfacePlugins> => ipcRenderer.invoke("chef:plugins"),
  pluginsReady: (): void => ipcRenderer.send("chef:plugins-ready"),
  onPluginEvent: (listener: (event: PluginEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, event: PluginEvent) => listener(event);

    ipcRenderer.on("chef:plugin-event", handler);

    return () => ipcRenderer.removeListener("chef:plugin-event", handler);
  },
  onPluginsChanged: (listener: () => void): (() => void) => {
    const handler = () => listener();

    ipcRenderer.on("chef:plugins-changed", handler);

    return () => ipcRenderer.removeListener("chef:plugins-changed", handler);
  },
  setSafeMode: (on: boolean): void => ipcRenderer.send("chef:set-safe-mode", on),
  onManagePlugins: (listener: () => void): (() => void) => {
    const handler = () => listener();

    ipcRenderer.on("chef:manage-plugins", handler);

    return () => ipcRenderer.removeListener("chef:manage-plugins", handler);
  },
  onInspect: (listener: () => void): (() => void) => {
    const handler = () => listener();

    ipcRenderer.on("chef:inspect", handler);

    return () => ipcRenderer.removeListener("chef:inspect", handler);
  },
  chooseDirectory: (): Promise<string | null> => ipcRenderer.invoke("chef:choose-directory"),
  showInFolder: (target: string): Promise<boolean> =>
    ipcRenderer.invoke("chef:show-in-folder", target),
  notify: (notification: AttentionNotification): void =>
    ipcRenderer.send("chef:notify", notification),
  onNotificationClick: (listener: (missionId: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, missionId: string) => listener(missionId);
    ipcRenderer.on("chef:notification-clicked", handler);

    return () => ipcRenderer.removeListener("chef:notification-clicked", handler);
  },
  capsLightSupported: (): Promise<boolean> => ipcRenderer.invoke("chef:caps-light-supported"),
  setCapsLight: (mode: "blink" | "test" | "off"): void =>
    ipcRenderer.send("chef:set-caps-light", mode),
  connectionState: (): Promise<ConnectionState> => ipcRenderer.invoke("chef:connection-state"),
  onSnapshotChange: (listener: (snapshot: Snapshot) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: Snapshot) => listener(snapshot);
    ipcRenderer.on("chef:snapshot-changed", handler);

    return () => ipcRenderer.removeListener("chef:snapshot-changed", handler);
  },
  onTerminalEvent: (listener: (event: TerminalEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, event: TerminalEvent) => listener(event);
    ipcRenderer.on("chef:terminal-event", handler);

    return () => ipcRenderer.removeListener("chef:terminal-event", handler);
  },
  onThreadEvent: (listener: (push: ThreadPush) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, push: ThreadPush) => listener(push);

    ipcRenderer.on("chef:thread-event", handler);

    return () => ipcRenderer.removeListener("chef:thread-event", handler);
  },
  onAgentAccountLogin: (listener: (login: AgentAccountLogin) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, login: AgentAccountLogin) =>
      listener(login);

    ipcRenderer.on("chef:agent-account-login", handler);

    return () => ipcRenderer.removeListener("chef:agent-account-login", handler);
  },
  onAiReviewChange: (listener: (review: AiReview) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, review: AiReview) => listener(review);

    ipcRenderer.on("chef:ai-review-changed", handler);

    return () => ipcRenderer.removeListener("chef:ai-review-changed", handler);
  },
  onReadingGuideChange: (listener: (guide: ReadingGuide) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, guide: ReadingGuide) => listener(guide);

    ipcRenderer.on("chef:reading-guide-changed", handler);

    return () => ipcRenderer.removeListener("chef:reading-guide-changed", handler);
  },
  onRemoteAccessChange: (listener: (push: RemoteAccessPush) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, push: RemoteAccessPush) => listener(push);
    ipcRenderer.on("chef:remote-access-changed", handler);

    return () => ipcRenderer.removeListener("chef:remote-access-changed", handler);
  },
  onConnectionChange: (listener: (state: ConnectionState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: ConnectionState) => listener(state);
    ipcRenderer.on("chef:connection-changed", handler);

    return () => ipcRenderer.removeListener("chef:connection-changed", handler);
  },
  appUpdate: (): Promise<AppUpdate> => ipcRenderer.invoke("chef:app-update"),
  onAppUpdateChange: (listener: (update: AppUpdate) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, update: AppUpdate) => listener(update);
    ipcRenderer.on("chef:app-update-changed", handler);

    return () => ipcRenderer.removeListener("chef:app-update-changed", handler);
  },
  checkForAppUpdate: (): void => ipcRenderer.send("chef:check-for-app-update"),
  applyAppUpdate: (): void => ipcRenderer.send("chef:apply-app-update"),
  updatedRelease: (): Promise<UpdatedRelease | null> => ipcRenderer.invoke("chef:updated-release"),
  acknowledgeUpdatedRelease: (): void => ipcRenderer.send("chef:acknowledge-updated-release"),
});
