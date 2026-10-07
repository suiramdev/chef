import {
  TerminalEvent,
  ConversationEvent,
  type AgentAccountStatus,
  type ForgeProvider,
  type ForgeStatus,
  type LocalTool,
  type PullRequest,
  type TerminalSession,
  type WorkspacePullRequest,
  type WorkspaceChanges,
  type WorkspaceFileDiff,
} from "@chef/domain";
import {
  decodeResponse,
  Snapshot,
  type Command,
  type CreateProjectCommand,
  type StartConversationCommand,
  type SendMessageCommand,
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
      request(command: string): Promise<Reply>;
      chooseDirectory(): Promise<string | null>;
      onSnapshotChange(listener: (snapshot: Snapshot) => void): () => void;
      onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
      onConversationEvent(listener: (event: ConversationEvent) => void): () => void;
      onConnectionChange(listener: (state: ConnectionState) => void): () => void;
    };
  }
}

async function send(command: Command): Promise<Reply> {
  const response = decodeResponse(await window.chef.request(JSON.stringify(command)));

  if (response.type === "error")
    throw new RequestError(response.message, response.field, response.sourceIndex);

  if (
    response.type === "snapshot-changed" ||
    response.type === "terminal-event" ||
    response.type === "conversation-event"
  )
    throw new Error("Unexpected response from the local service");

  return response;
}

export const desktop = {
  request: async (command: SnapshotCommand): Promise<Snapshot> => {
    const response = await send(command);

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
    return response.snapshot;
  },
  createAgentAccount: async (
    command: Extract<SnapshotCommand, { type: "create-agent-account" }>,
  ): Promise<{ agentAccountId: string; snapshot: Snapshot }> => {
    const response = await send(command);

    if (response.type !== "agent-account-created")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  createProject: async (
    command: CreateProjectCommand,
  ): Promise<{ projectId: string; snapshot: Snapshot }> => {
    const response = await send(command);

    if (response.type !== "project-created")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  startConversation: async (command: StartConversationCommand) => {
    const response = await send(command);

    if (response.type !== "conversation-started")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  sendMessage: async (command: SendMessageCommand): Promise<void> => {
    const response = await send(command);

    if (response.type !== "conversation-ack")
      throw new Error("Unexpected response from the local service");
  },
  conversation: async (threadId: string, after = 0) => {
    const response = await send({ type: "conversation", threadId, after });

    if (response.type !== "conversation-state")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  cancelRun: async (threadId: string): Promise<void> => {
    const response = await send({ type: "cancel-run", threadId });

    if (response.type !== "conversation-ack")
      throw new Error("Unexpected response from the local service");
  },
  respondApproval: async (
    command: Extract<Command, { type: "respond-approval" }>,
  ): Promise<void> => {
    const response = await send(command);

    if (response.type !== "conversation-ack")
      throw new Error("Unexpected response from the local service");
  },
  agentAccountStatus: async (agentAccountId: string): Promise<AgentAccountStatus> => {
    const response = await send({ type: "agent-account-status", agentAccountId });

    if (response.type !== "agent-account-status")
      throw new Error("Unexpected response from the local service");

    return response.status;
  },
  refreshThread: async (threadId: string): Promise<void> => {
    const response = await send({ type: "refresh-thread", threadId });

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
  },
  threadPullRequests: async (threadId: string): Promise<ReadonlyArray<WorkspacePullRequest>> => {
    const response = await send({ type: "thread-pull-requests", threadId });

    if (response.type !== "thread-pull-requests")
      throw new Error("Unexpected response from the local service");

    return response.pullRequests;
  },
  createPullRequest: async (
    command: Extract<Command, { type: "create-pull-request" }>,
  ): Promise<PullRequest> => {
    const response = await send(command);

    if (response.type !== "pull-request-created")
      throw new Error("Unexpected response from the local service");

    return response.pullRequest;
  },
  workspaceChanges: async (threadId: string, repositoryId: string): Promise<WorkspaceChanges> => {
    const response = await send({ type: "workspace-changes", threadId, repositoryId });

    if (response.type !== "workspace-changes")
      throw new Error("Unexpected response from the local service");

    return response.changes;
  },
  workspaceFileDiff: async (
    threadId: string,
    repositoryId: string,
    path: string,
    staged: boolean,
  ): Promise<WorkspaceFileDiff> => {
    const response = await send({
      type: "workspace-file-diff",
      threadId,
      repositoryId,
      path,
      staged,
    });

    if (response.type !== "workspace-file-diff")
      throw new Error("Unexpected response from the local service");

    return response.diff;
  },
  openTerminal: async (
    command: Extract<TerminalCommand, { type: "open-terminal" }>,
  ): Promise<TerminalSession> => {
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
  onConversationEvent: (listener: (event: ConversationEvent) => void): (() => void) =>
    window.chef.onConversationEvent((event) =>
      listener(Schema.decodeUnknownSync(ConversationEvent)(event)),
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
