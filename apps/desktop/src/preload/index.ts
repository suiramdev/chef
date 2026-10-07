import type { ConversationEvent, TerminalEvent } from "@chef/domain";
import type { Reply, Snapshot } from "@chef/protocol";
import { contextBridge, ipcRenderer } from "electron";

type ConnectionState = { connected: boolean };

contextBridge.exposeInMainWorld("chef", {
  request: (command: string): Promise<Reply> => ipcRenderer.invoke("chef:command", command),
  chooseDirectory: (): Promise<string | null> => ipcRenderer.invoke("chef:choose-directory"),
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
  onConversationEvent: (listener: (event: ConversationEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, event: ConversationEvent) =>
      listener(event);

    ipcRenderer.on("chef:conversation-event", handler);

    return () => ipcRenderer.removeListener("chef:conversation-event", handler);
  },
  onConnectionChange: (listener: (state: ConnectionState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: ConnectionState) => listener(state);
    ipcRenderer.on("chef:connection-changed", handler);

    return () => ipcRenderer.removeListener("chef:connection-changed", handler);
  },
});
