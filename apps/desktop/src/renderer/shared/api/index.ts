import {
  TerminalEvent,
  type ForgeProvider,
  type ForgeStatus,
  type LocalTool,
  type Session,
} from "@chef/domain";
import {
  decodeResponse,
  Snapshot,
  type Command,
  type CreateProjectCommand,
  type CreateThreadCommand,
  type ForgePage,
  type ForgeQuery,
  type Reply,
  type RequestField,
  type SnapshotCommand,
  type TerminalCommand,
  type TerminalReplay,
} from "@chef/protocol";
import { Schema } from "effect";

export { DesktopStateContext, useDesktopState, type DesktopView } from "./state";

export type ConnectionState = { connected: boolean };

export class RequestError extends Error {
  constructor(
    message: string,
    readonly field?: RequestField,
    readonly sourceIndex?: number,
  ) {
    super(message);
  }
}

declare global {
  interface Window {
    chef: {
      request(command: Command): Promise<Reply>;
      chooseDirectory(): Promise<string | null>;
      onSnapshotChange(listener: (snapshot: Snapshot) => void): () => void;
      onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
      onConnectionChange(listener: (state: ConnectionState) => void): () => void;
    };
  }
}

async function send(command: Command): Promise<Reply> {
  const response = decodeResponse(await window.chef.request(command));

  if (response.type === "error")
    throw new RequestError(response.message, response.field, response.sourceIndex);

  if (response.type === "snapshot-changed" || response.type === "terminal-event")
    throw new Error("Unexpected response from the local service");

  return response;
}

export const desktop = {
  request: async (command: SnapshotCommand): Promise<Snapshot> => {
    const response = await send(command);

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
    return response.snapshot;
  },
  createProject: async (
    command: CreateProjectCommand,
  ): Promise<{ projectId: string; snapshot: Snapshot }> => {
    const response = await send(command);

    if (response.type !== "project-created")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  createThread: async (
    command: CreateThreadCommand,
  ): Promise<{ threadId: string; snapshot: Snapshot }> => {
    const response = await send(command);

    if (response.type !== "thread-created")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  refreshThread: async (threadId: string): Promise<void> => {
    const response = await send({ type: "refresh-thread", threadId });

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
  },
  openTerminal: async (
    command: Extract<TerminalCommand, { type: "open-terminal" }>,
  ): Promise<Session> => {
    const response = await send(command);

    if (response.type !== "terminal-opened")
      throw new Error("Unexpected response from the local service");

    return response.session;
  },
  attachTerminal: async (
    command: Extract<TerminalCommand, { type: "attach-terminal" }>,
  ): Promise<TerminalReplay> => {
    const response = await send(command);

    if (response.type !== "terminal-replay")
      throw new Error("Unexpected response from the local service");

    return response.replay;
  },
  terminalCommand: async (
    command: Exclude<TerminalCommand, { type: "open-terminal" | "attach-terminal" }>,
  ): Promise<void> => {
    const response = await send(command);

    if (response.type !== "terminal-ack")
      throw new Error("Unexpected response from the local service");
  },
  onTerminalEvent: (listener: (event: TerminalEvent) => void): (() => void) =>
    window.chef.onTerminalEvent((event) =>
      listener(Schema.decodeUnknownSync(TerminalEvent)(event)),
    ),
  tools: async (): Promise<ReadonlyArray<LocalTool>> => {
    const response = await send({ type: "tools" });

    if (response.type !== "tools") throw new Error("Unexpected response from the local service");
    return response.tools;
  },
  forgeRepositories: async (query: ForgeQuery): Promise<ForgePage> => {
    const response = await send({ type: "forge-repositories", query });

    if (response.type !== "forge-repositories")
      throw new Error("Unexpected response from the local service");

    return response.page;
  },
  forgeStatus: async (provider: ForgeProvider): Promise<ForgeStatus> => {
    const response = await send({ type: "forge-status", provider });

    if (response.type !== "forge-status")
      throw new Error("Unexpected response from the local service");

    return response.status;
  },
  chooseDirectory: async (): Promise<string | null> =>
    Schema.decodeUnknownSync(Schema.NullOr(Schema.String))(await window.chef.chooseDirectory()),
  onSnapshotChange: (listener: (snapshot: Snapshot) => void): (() => void) =>
    window.chef.onSnapshotChange((snapshot) =>
      listener(Schema.decodeUnknownSync(Snapshot)(snapshot)),
    ),
  onConnectionChange: window.chef.onConnectionChange,
};

export function userMessage(cause: unknown): string {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': Error: /, "")
    : "The request failed. Try again.";
}
