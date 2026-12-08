import type { AgentAccountLogin, TerminalEvent } from "@chef/domain";
import type { Command, DaemonEnvironment, Push, Reply, Snapshot } from "@chef/protocol";
import { contextBridge, ipcRenderer } from "electron";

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
  request: (command: Command): Promise<Reply> => ipcRenderer.invoke("chef:command", command),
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
});
