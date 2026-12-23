import type { AgentAccountLogin, TerminalEvent } from "@chef/domain";
import type { Command, DaemonEnvironment, Push, Reply, Snapshot } from "@chef/protocol";
import { contextBridge, ipcRenderer } from "electron";

import type {
  TeamAction,
  TeamActionResult,
  TeamEntry,
  TeamMembership,
  TeamOffer,
} from "../main/team";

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
  readonly linksTeams: boolean;
};

type ServerPush = { readonly serverId: string; readonly push: Push };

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
  requestServer: (serverId: string, command: Command): Promise<Reply> =>
    ipcRenderer.invoke("chef:server-command", serverId, command),
  servers: (): Promise<ReadonlyArray<ServerInfo>> => ipcRenderer.invoke("chef:servers"),
  addServer: (input: { address: string; code: string; name: string }): Promise<ServerInfo> =>
    ipcRenderer.invoke("chef:add-server", input),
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
  team: (): Promise<TeamMembership | null> => ipcRenderer.invoke("chef:team"),
  refreshTeam: (): Promise<TeamMembership | null> => ipcRenderer.invoke("chef:refresh-team"),
  inspectTeam: (addressOrLink: string): Promise<TeamOffer> =>
    ipcRenderer.invoke("chef:inspect-team", addressOrLink),
  enterTeam: (entry: TeamEntry): Promise<TeamMembership> =>
    ipcRenderer.invoke("chef:enter-team", entry),
  actOnTeam: (action: TeamAction): Promise<TeamActionResult> =>
    ipcRenderer.invoke("chef:team-action", action),
  cancelTeamEntry: (): Promise<void> => ipcRenderer.invoke("chef:cancel-team-entry"),
  linkServerToTeam: (serverId: string): Promise<Reply> =>
    ipcRenderer.invoke("chef:link-server-to-team", serverId),
  signOutTeam: (): Promise<{ readonly ended: boolean }> => ipcRenderer.invoke("chef:sign-out-team"),
  onTeamChange: (listener: (membership: TeamMembership | null) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, membership: TeamMembership | null) =>
      listener(membership);

    ipcRenderer.on("chef:team-changed", handler);

    return () => ipcRenderer.removeListener("chef:team-changed", handler);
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
