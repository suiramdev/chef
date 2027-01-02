import {
  type ActivityDay,
  AgentAccountLogin,
  type AgentChange,
  AiReview,
  type AgentMemoryFile,
  type HuggingFaceModelId,
  type SpeechSettings,
  ReadingGuide,
  type Bot,
  TerminalEvent,
  ThreadEvent,
  ThreadId,
  type AgentAccountModels,
  type AgentAccountProviders,
  type AgentAccountStatus,
  type ForgeComparison,
  type ForgeItemAction,
  type ForgeItemDetail,
  type ForgeItemFile,
  type ForgeItemKind,
  type ForgeItems,
  type ForgeItemScope,
  type ForgeItemTarget,
  type ForgeRepositoryChoices,
  type ForgeRepositoryTarget,
  type ForgeProvider,
  type ForgeStatus,
  type LocalTool,
  type MessageAttachment,
  type MessageMatch,
  type MarketplaceCatalog,
  type DaemonSafeMode,
  type InstalledPlugin,
  type PluginUpdate,
  type PiExtensionCatalog,
  type PullRequest,
  type Skill,
  type SkillCatalog,
  type SkillDocument,
  type TerminalSession,
  type WorkspacePullRequest,
  type WorkspaceChanges,
  type WorkspaceEntry,
  type WorkspaceDirectoryEntry,
  type WorkspaceFile,
  type WorkspaceFileDiff,
  type WorkspaceFileSave,
  type WorkspaceGitAction,
} from "@chef/domain";
import {
  decodeResponse,
  isPush,
  Snapshot,
  type Command,
  type MarketplaceCommand,
  type PiExtensionCommand,
  type CommandScope,
  type DaemonEnvironment,
  type Device,
  type ErrorCode,
  type ErrorDetails,
  type ListenerSettings,
  type PairingOffer,
  type Push,
  type RemoteListener,
  type AgentAccountLoginCommand,
  type AgentAccountProvidersCommand,
  type BotCommand,
  type CreateProjectCommand,
  type GenerateCommitMessageCommand,
  type ImproveDraftCommand,
  type RephrasedMention,
  type RephrasePromptCommand,
  type Heard,
  type SpeechCommand,
  type FoundSpeechModel,
  type SpeechModelId,
  type SpeechModelKind,
  type SpeechStatus,
  type StartMissionCommand,
  type ReactToMessageCommand,
  type RemoveReactionCommand,
  type SendMessageCommand,
  type SendAgentMessageCommand,
  type MessageDelivery,
  type ForgePage,
  type McpServerCommand,
  type NavigationCommand,
  type OpenPullRequestCommand,
  type WritePullRequestCommand,
  type ForgeQuery,
  type Reply,
  type RequestField,
  type SkillCommand,
  type SkillListScope,
  type SnapshotCommand,
  type TerminalCommand,
  type TerminalReplay,
} from "@chef/protocol";
import { Match, Schema } from "effect";

import { toBase64 } from "../lib/base64";
import { requestCache } from "../lib/request-cache";
import { AppUpdate, decodeAppUpdate, decodeUpdatedRelease, UpdatedRelease } from "./app-update";
import {
  decodeServer,
  decodeServerPreview,
  decodeServers,
  localServerId,
  qualify,
  ServerInfo,
  ServerPreview,
  unqualify,
} from "./servers";

export {
  busyMissionIds,
  DesktopStateContext,
  listedServers,
  useBusyMissionIds,
  useDesktopState,
  type DesktopState,
  type DesktopView,
  type ServerView,
} from "./state";
export {
  localServerId,
  ScopedId,
  serverOf,
  serverStatusLabels,
  type ServerInfo,
  type ServerPreview,
  type ServerStatus,
} from "./servers";

export type { AppUpdate, UpdatedRelease } from "./app-update";

export type ConnectionState = {
  connected: boolean;
  environment: DaemonEnvironment | null;
  daemonOutdated: boolean;
  incompatible: string | null;
};

export type SafeMode = "requested" | "failed-start";

export class RequestError extends Error {
  constructor(
    message: string,
    readonly field?: RequestField,
    readonly sourceIndex?: number,
    readonly code?: ErrorCode,
    readonly details?: ErrorDetails,
  ) {
    super(message);
  }
}

export const isPluginUnavailable = (cause: unknown): cause is RequestError =>
  cause instanceof RequestError && cause.code === "plugin-unavailable";

export type PluginEvent = {
  readonly serverId: string;
  readonly plugin: string;
  readonly event: string;
  readonly data: string;
};

export type ServerPlugins = {
  readonly plugins: ReadonlyArray<InstalledPlugin>;
  readonly allOff: boolean;
};

export type RemoteAccessPush = Extract<
  Push,
  { type: "pairing-changed" | "devices-changed" | "remote-listener-changed" }
>;

function isRemoteAccessPush(push: Push): push is RemoteAccessPush {
  return (
    push.type === "pairing-changed" ||
    push.type === "devices-changed" ||
    push.type === "remote-listener-changed"
  );
}

declare global {
  interface Window {
    chef: {
      platform: NodeJS.Platform;
      onboarding: boolean;
      request(command: Command): Promise<Reply>;
      requestServer(serverId: string, command: Command): Promise<Reply>;
      servers(): Promise<ReadonlyArray<typeof ServerInfo.Encoded>>;
      previewServer(input: {
        address: string;
        code: string;
        netbirdHost?: string;
      }): Promise<typeof ServerPreview.Encoded>;
      addServer(input: {
        address: string;
        code: string;
        name: string;
        netbirdHost?: string;
      }): Promise<typeof ServerInfo.Encoded>;
      renameServer(id: string, name: string): Promise<void>;
      removeServer(id: string): Promise<void>;
      setServerEnabled(id: string, enabled: boolean): Promise<void>;
      retryServer(id: string): Promise<void>;
      onServersChange(
        listener: (servers: ReadonlyArray<typeof ServerInfo.Encoded>) => void,
      ): () => void;
      onServerPush(listener: (push: { serverId: string; push: Push }) => void): () => void;
      plugins(): Promise<{
        safeMode: SafeMode | null;
        daemonSafeMode: DaemonSafeMode | null;
        plugins: ReadonlyArray<InstalledPlugin>;
      }>;
      pluginsReady(): void;
      onPluginEvent(
        listener: (event: { plugin: string; event: string; data: string }) => void,
      ): () => void;
      onPluginsChanged(listener: () => void): () => void;
      setSafeMode(on: boolean): void;
      onManagePlugins(listener: () => void): () => void;
      onInspect(listener: () => void): () => void;
      chooseDirectory(): Promise<string | null>;
      showInFolder(target: string): Promise<boolean>;
      notify(notification: { missionId: string; title: string; body: string }): void;
      onNotificationClick(listener: (missionId: string) => void): () => void;
      capsLightSupported(): Promise<boolean>;
      setCapsLight(mode: "blink" | "test" | "off"): void;
      connectionState(): Promise<ConnectionState>;
      onSnapshotChange(listener: (snapshot: Snapshot) => void): () => void;
      onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
      onThreadEvent(listener: (push: { threadId: string; event: ThreadEvent }) => void): () => void;
      onAgentAccountLogin(listener: (login: AgentAccountLogin) => void): () => void;
      onAiReviewChange(listener: (review: typeof AiReview.Encoded) => void): () => void;
      onReadingGuideChange(listener: (guide: typeof ReadingGuide.Encoded) => void): () => void;
      onRemoteAccessChange(listener: (push: RemoteAccessPush) => void): () => void;
      onConnectionChange(listener: (state: ConnectionState) => void): () => void;
      appUpdate(): Promise<typeof AppUpdate.Encoded>;
      onAppUpdateChange(listener: (update: typeof AppUpdate.Encoded) => void): () => void;
      checkForAppUpdate(): void;
      applyAppUpdate(): void;
      updatedRelease(): Promise<typeof UpdatedRelease.Encoded | null>;
      acknowledgeUpdatedRelease(): void;
    };
  }
}

export type AiReviewCommand = Extract<
  Command,
  {
    type:
      | "start-ai-review"
      | "stop-ai-review"
      | "answer-ai-review"
      | "dismiss-ai-finding"
      | "publish-ai-review"
      | "mark-ai-findings-published"
      | "assign-ai-findings";
  }
>;

export type ReadingGuideCommand = Extract<
  Command,
  {
    type: "reading-guide" | "write-reading-guide" | "stop-reading-guide" | "ask-reading-guide";
  }
>;

async function send(
  command: Command,
  serverId: string = localServerId,
): Promise<Exclude<Reply, { type: "error" }>> {
  const unwrapped = unqualify(command);
  const routed = unwrapped.serverId === localServerId ? { ...unwrapped, serverId } : unwrapped;

  const local = routed.serverId === localServerId;
  const response = qualify(
    routed.serverId,
    decodeResponse(
      local
        ? await window.chef.request(routed.value)
        : await window.chef.requestServer(routed.serverId, routed.value),
    ),
  );

  if (response.type === "error")
    throw new RequestError(
      response.message,
      response.field,
      response.sourceIndex,
      response.code,
      response.details,
    );

  if (isPush(response)) throw new Error("Unexpected response from the local service");

  return response;
}

async function speechReply(command: SpeechCommand): Promise<SpeechStatus> {
  const response = await send(command);

  if (response.type !== "speech-status")
    throw new Error("Unexpected response from the local service");

  return response.status;
}

type ServerPushed = { serverId: string; push: Push };

function onServerPush(listener: (pushed: ServerPushed) => void): () => void {
  return window.chef.onServerPush(({ serverId, push }) => {
    const decoded = decodeResponse(push);

    if (isPush(decoded)) listener({ serverId, push: qualify(serverId, decoded) });
  });
}

function onServersChange(listener: (servers: ReadonlyArray<ServerInfo>) => void): () => void {
  return window.chef.onServersChange((servers) => listener(decodeServers(servers)));
}

function memoryReply(response: Reply): ReadonlyArray<AgentMemoryFile> {
  if (response.type !== "agent-memory")
    throw new Error("Unexpected response from the local service");

  return response.files;
}

function changeReply(response: Reply): AgentChange {
  if (response.type !== "agent-change")
    throw new Error("Unexpected response from the local service");

  return response.change;
}

function marketplaceReply(response: Reply): MarketplaceCatalog {
  if (response.type !== "marketplace")
    throw new Error("Unexpected response from the local service");

  return response.catalog;
}

async function piPackageCommand(
  command: Exclude<PiExtensionCommand, { type: "pi-extension-catalog" }>,
): Promise<PiExtensionCatalog> {
  const response = await send(command);

  if (response.type !== "pi-extension-catalog")
    throw new Error("Unexpected response from the local service");

  return response.catalog;
}

// SAFETY: a Mission tab re-selects itself each time it is shown; the last destination is written only when it changes. Snapshot commands can clear it (select-project, archive, delete), so any of them forgets what was written, as does a pushed snapshot whose last destination differs, such as one written by another client.
let selectedMissionId: string | undefined;

const skillListing = requestCache<ReadonlyArray<Skill>>();

async function acknowledge(command: Command): Promise<MessageDelivery> {
  const response = await send(command);

  if (response.type !== "thread-ack") throw new Error("Unexpected response from the local service");

  return response.delivery ?? "started";
}

export const desktop = {
  mcpServer: async (
    command: Exclude<McpServerCommand, { type: "list-mcp-servers" }>,
  ): Promise<Snapshot> => {
    const response = await send(command);

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
    return response.snapshot;
  },
  createBot: async (command: Extract<BotCommand, { type: "create-bot" }>): Promise<Bot> => {
    const response = await send(command);

    if (response.type !== "bot") throw new Error("Unexpected response from the local service");
    return response.bot;
  },
  changeBot: async (
    command: Extract<BotCommand, { type: "update-bot" | "archive-bot" | "delete-bot" }>,
  ): Promise<Snapshot> => {
    const response = await send(command);

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
    return response.snapshot;
  },
  request: async (command: SnapshotCommand, serverId?: string): Promise<Snapshot> => {
    selectedMissionId = undefined;
    const response = await send(command, serverId);

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
    return response.snapshot;
  },
  navigate: async (command: NavigationCommand): Promise<void> => {
    if (command.type === "select-mission") {
      if (selectedMissionId === command.missionId) return;
      selectedMissionId = command.missionId;
    }

    const sending = send(command);

    sending.catch(() => {
      if (command.type === "select-mission" && selectedMissionId === command.missionId)
        selectedMissionId = undefined;
    });

    const response = await sending;

    if (response.type !== "ack") throw new Error("Unexpected response from the local service");
  },
  createProject: async (
    command: CreateProjectCommand,
    serverId?: string,
  ): Promise<{ projectId: string; snapshot: Snapshot }> => {
    const response = await send(command, serverId);

    if (response.type !== "project-created")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  createDraft: async (
    command: Extract<SnapshotCommand, { type: "create-draft" }>,
  ): Promise<{ draftId: string; snapshot: Snapshot }> => {
    const response = await send(command);

    if (response.type !== "draft-created")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  startMission: async (command: StartMissionCommand) => {
    const response = await send(command);

    if (response.type !== "mission-started")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  sendMessage: (command: SendMessageCommand): Promise<MessageDelivery> => acknowledge(command),
  thread: async (missionId: string, threadId: string, after = 0) => {
    const response = await send({ type: "thread", missionId, threadId, after });

    if (response.type !== "thread-state")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  agentChat: async (botId: string, before?: number) => {
    const response = await send({ type: "agent-chat", botId, before });

    if (response.type !== "agent-chat-state")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  searchMessages: async (
    query: string,
    serverId: string,
  ): Promise<{ messages: ReadonlyArray<MessageMatch>; indexing: boolean }> => {
    const response = await send(
      { type: "search-messages", query, missionsOnly: serverId !== localServerId },
      serverId,
    );

    if (response.type !== "message-matches")
      throw new Error("Unexpected response from the local service");

    return { messages: response.messages, indexing: response.indexing };
  },
  sendAgentMessage: async (
    command: SendAgentMessageCommand,
  ): Promise<{ threadId: string; delivery: MessageDelivery }> => {
    const response = await send(command);

    if (response.type !== "agent-message-sent")
      throw new Error("Unexpected response from the local service");

    return { threadId: response.threadId, delivery: response.delivery };
  },
  reactToMessage: (reaction: Omit<ReactToMessageCommand, "type">): Promise<MessageDelivery> =>
    acknowledge({ type: "react-to-message", ...reaction }),
  removeReaction: async (reaction: Omit<RemoveReactionCommand, "type">): Promise<void> => {
    await acknowledge({ type: "remove-reaction", ...reaction });
  },
  cancelRun: async (missionId: string | null, threadId: string): Promise<void> => {
    await acknowledge({ type: "cancel-run", missionId, threadId });
  },
  rewindThread: async (missionId: string, threadId: string, messageId: string): Promise<void> => {
    const response = await send({ type: "rewind-thread", missionId, threadId, messageId });

    if (response.type !== "thread-ack")
      throw new Error("Unexpected response from the local service");
  },
  forkMission: async (missionId: string, threadId: string, messageId: string) => {
    const response = await send({ type: "fork-mission", missionId, threadId, messageId });

    if (response.type !== "mission-started")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  respondApproval: async (
    command: Extract<Command, { type: "respond-approval" }>,
  ): Promise<void> => {
    await acknowledge(command);
  },
  agentAccountStatus: async (agentAccountId: string): Promise<AgentAccountStatus> => {
    const response = await send({ type: "agent-account-status", agentAccountId });

    if (response.type !== "agent-account-status")
      throw new Error("Unexpected response from the local service");

    return response.status;
  },
  agentAccountLogin: async (command: AgentAccountLoginCommand): Promise<AgentAccountLogin> => {
    const response = await send(command);

    if (response.type !== "agent-account-login")
      throw new Error("Unexpected response from the local service");

    return response.login;
  },
  onAgentAccountLogin: (listener: (login: AgentAccountLogin) => void): (() => void) =>
    window.chef.onAgentAccountLogin((login) =>
      listener(Schema.decodeUnknownSync(AgentAccountLogin)(login)),
    ),
  refreshMission: async (missionId: string): Promise<void> => {
    const response = await send({ type: "refresh-mission", missionId });

    if (response.type !== "ack") throw new Error("Unexpected response from the local service");
  },
  missionPullRequests: async (missionId: string): Promise<ReadonlyArray<WorkspacePullRequest>> => {
    const response = await send({ type: "mission-pull-requests", missionId });

    if (response.type !== "mission-pull-requests")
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
  activity: async (
    projectId: string | null,
    botId?: string,
  ): Promise<ReadonlyArray<ActivityDay>> => {
    const response = await send({ type: "activity", projectId, botId });

    if (response.type !== "activity") throw new Error("Unexpected response from the local service");

    return response.days;
  },
  updatePullRequest: async (
    command: Extract<Command, { type: "update-pull-request" }>,
  ): Promise<PullRequest> => {
    const response = await send(command);

    if (response.type !== "pull-request-updated")
      throw new Error("Unexpected response from the local service");

    return response.pullRequest;
  },
  mergePullRequest: async (
    command: Extract<Command, { type: "merge-pull-request" }>,
  ): Promise<PullRequest> => {
    const response = await send(command);

    if (response.type !== "pull-request-updated")
      throw new Error("Unexpected response from the local service");

    return response.pullRequest;
  },
  pullRequestBranches: async (
    command: Extract<Command, { type: "pull-request-branches" }>,
  ): Promise<ReadonlyArray<string>> => {
    const response = await send(command);

    if (response.type !== "pull-request-branches")
      throw new Error("Unexpected response from the local service");

    return response.branches;
  },
  forgeItems: async (scope?: ForgeItemScope): Promise<ForgeItems> => {
    const response = await send({ type: "forge-items", scope });

    if (response.type !== "forge-items")
      throw new Error("Unexpected response from the local service");

    return response.forgeItems;
  },
  searchForgeItems: async (
    projectId: string | null,
    query: string,
    kind?: ForgeItemKind,
    serverId?: string,
  ): Promise<ForgeItems> => {
    const response = await send({ type: "search-forge-items", projectId, query, kind }, serverId);

    if (response.type !== "forge-items")
      throw new Error("Unexpected response from the local service");

    return response.forgeItems;
  },
  forgeItem: async (item: ForgeItemTarget): Promise<ForgeItemDetail> => {
    const response = await send({ type: "forge-item", item });

    if (response.type !== "forge-item")
      throw new Error("Unexpected response from the local service");

    return response.item;
  },
  forgeItemFiles: async (
    item: ForgeItemTarget,
  ): Promise<{ files: ReadonlyArray<ForgeItemFile>; truncated: boolean }> => {
    const response = await send({ type: "forge-item-files", item });

    if (response.type !== "forge-item-files")
      throw new Error("Unexpected response from the local service");

    return { files: response.files, truncated: response.truncated };
  },
  forgeCheckLog: async (item: ForgeItemTarget, url: string): Promise<string | null> => {
    const response = await send({ type: "forge-check-log", item, url });

    if (response.type !== "forge-check-log")
      throw new Error("Unexpected response from the local service");

    return response.log;
  },
  actOnForgeItem: async (item: ForgeItemTarget, action: ForgeItemAction): Promise<void> => {
    const response = await send({ type: "act-on-forge-item", item, action });

    if (response.type !== "ack") throw new Error("Unexpected response from the local service");
  },
  aiReviews: async (item: ForgeItemTarget): Promise<ReadonlyArray<AiReview>> => {
    const response = await send({ type: "ai-reviews", item });

    if (response.type !== "ai-reviews")
      throw new Error("Unexpected response from the local service");

    return response.reviews;
  },
  aiReview: async (command: AiReviewCommand): Promise<AiReview> => {
    const response = await send(command);

    if (response.type !== "ai-review")
      throw new Error("Unexpected response from the local service");

    return response.review;
  },
  onAiReviewChange: (listener: (review: AiReview) => void): (() => void) =>
    window.chef.onAiReviewChange((review) => listener(Schema.decodeUnknownSync(AiReview)(review))),
  readingGuide: async (command: ReadingGuideCommand): Promise<ReadingGuide | null> => {
    const response = await send(command);

    if (response.type !== "reading-guide")
      throw new Error("Unexpected response from the local service");

    return response.guide;
  },
  onReadingGuideChange: (listener: (guide: ReadingGuide) => void): (() => void) =>
    window.chef.onReadingGuideChange((guide) =>
      listener(Schema.decodeUnknownSync(ReadingGuide)(guide)),
    ),
  forgeRepositoryChoices: async (
    repository: ForgeRepositoryTarget,
  ): Promise<ForgeRepositoryChoices> => {
    const response = await send({ type: "forge-repository-choices", repository });

    if (response.type !== "forge-repository-choices")
      throw new Error("Unexpected response from the local service");

    return response.choices;
  },
  compareForgeBranches: async (
    repository: ForgeRepositoryTarget,
    base: string,
    head: string,
  ): Promise<ForgeComparison> => {
    const response = await send({ type: "compare-forge-branches", repository, base, head });

    if (response.type !== "forge-comparison")
      throw new Error("Unexpected response from the local service");

    return response.comparison;
  },
  openPullRequest: async (
    command: OpenPullRequestCommand,
  ): Promise<{ item: ForgeItemTarget; problems: ReadonlyArray<string> }> => {
    const response = await send(command);

    if (response.type !== "pull-request-opened")
      throw new Error("Unexpected response from the local service");

    return { item: response.item, problems: response.problems };
  },
  writePullRequest: async (
    command: WritePullRequestCommand,
  ): Promise<{ title: string; body: string }> => {
    const response = await send(command);

    if (response.type !== "pull-request-text")
      throw new Error("Unexpected response from the local service");

    return { title: response.title, body: response.body };
  },
  cancelPullRequestText: async (requestId: string): Promise<void> => {
    const response = await send({ type: "cancel-pull-request-text", requestId });

    if (response.type !== "ack") throw new Error("Unexpected response from the local service");
  },
  repositoryBranches: async (
    projectId: string,
    repositoryId: string,
    { local = false }: { local?: boolean } = {},
  ): Promise<{
    current: string | null;
    defaultBranch: string | null;
    branches: ReadonlyArray<string>;
    checkedOut: ReadonlyArray<string>;
  }> => {
    const response = await send({ type: "repository-branches", projectId, repositoryId, local });

    if (response.type !== "repository-branches")
      throw new Error("Unexpected response from the local service");

    return {
      current: response.current,
      defaultBranch: response.defaultBranch,
      branches: response.branches,
      checkedOut: response.checkedOut,
    };
  },
  workspaceChanges: async (missionId: string, repositoryId: string): Promise<WorkspaceChanges> => {
    const response = await send({ type: "workspace-changes", missionId, repositoryId });

    if (response.type !== "workspace-changes")
      throw new Error("Unexpected response from the local service");

    return response.changes;
  },
  workspaceGit: async (
    missionId: string,
    repositoryId: string,
    action: WorkspaceGitAction,
  ): Promise<WorkspaceChanges> => {
    const response = await send({ type: "workspace-git", missionId, repositoryId, action });

    if (response.type !== "workspace-changes")
      throw new Error("Unexpected response from the local service");

    return response.changes;
  },
  workspaceFileDiff: async (
    missionId: string,
    repositoryId: string,
    path: string,
    staged: boolean,
  ): Promise<WorkspaceFileDiff> => {
    const response = await send({
      type: "workspace-file-diff",
      missionId,
      repositoryId,
      path,
      staged,
    });

    if (response.type !== "workspace-file-diff")
      throw new Error("Unexpected response from the local service");

    return response.diff;
  },
  workspaceDirectory: async (
    missionId: string,
    repositoryId: string,
    path: string,
  ): Promise<ReadonlyArray<WorkspaceDirectoryEntry>> => {
    const response = await send({
      type: "list-workspace-directory",
      missionId,
      repositoryId,
      path,
    });

    if (response.type !== "workspace-directory")
      throw new Error("Unexpected response from the local service");

    return response.entries;
  },
  workspaceFile: async (
    missionId: string,
    repositoryId: string,
    path: string,
  ): Promise<WorkspaceFile> => {
    const response = await send({ type: "read-workspace-file", missionId, repositoryId, path });

    if (response.type !== "workspace-file")
      throw new Error("Unexpected response from the local service");

    return response.file;
  },
  saveWorkspaceFile: async (
    file: Omit<Extract<Command, { type: "write-workspace-file" }>, "type">,
  ): Promise<WorkspaceFileSave> => {
    const response = await send({ type: "write-workspace-file", ...file });

    if (response.type !== "workspace-file-written")
      throw new Error("Unexpected response from the local service");

    return response.result;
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
  stageAttachment: async (
    command: Omit<Extract<Command, { type: "stage-attachment" }>, "type">,
    serverId?: string,
  ): Promise<MessageAttachment> => {
    const response = await send({ type: "stage-attachment", ...command }, serverId);

    if (response.type !== "attachment-staged")
      throw new Error("Unexpected response from the local service");

    return response.attachment;
  },
  attachmentContent: async (
    missionId: string | null,
    attachmentId: string,
    threadId?: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> => {
    const response = await send({ type: "attachment-content", missionId, threadId, attachmentId });

    if (response.type !== "attachment-content")
      throw new Error("Unexpected response from the local service");

    return { attachment: response.attachment, data: response.data };
  },
  searchFiles: async (
    query: Omit<Extract<Command, { type: "search-files" }>, "type">,
  ): Promise<ReadonlyArray<WorkspaceEntry>> => {
    const response = await send({ type: "search-files", ...query });

    if (response.type !== "files") throw new Error("Unexpected response from the local service");
    return response.files;
  },
  // SAFETY: a maxAge reuses a listing read within that many milliseconds, or one still in flight; changing skills through Chef drops it.
  listSkills: (
    maxAge = 0,
    scope?: SkillListScope,
    serverId: string = localServerId,
  ): Promise<ReadonlyArray<Skill>> =>
    skillListing.read(`skills:${serverId}:${JSON.stringify(scope ?? null)}`, maxAge, async () => {
      const response = await send({ type: "list-skills", scope }, serverId);

      if (response.type !== "skills") throw new Error("Unexpected response from the local service");

      return response.skills;
    }),
  agentMemory: async (botId: string): Promise<ReadonlyArray<AgentMemoryFile>> =>
    memoryReply(await send({ type: "agent-memory", botId })),
  saveAgentMemory: async (
    botId: string,
    name: string,
    content: string,
  ): Promise<ReadonlyArray<AgentMemoryFile>> =>
    memoryReply(await send({ type: "save-agent-memory", botId, name, content })),
  deleteAgentMemory: async (botId: string, name: string): Promise<ReadonlyArray<AgentMemoryFile>> =>
    memoryReply(await send({ type: "delete-agent-memory", botId, name })),
  agentChange: async (changeId: string): Promise<AgentChange> =>
    changeReply(await send({ type: "agent-change", changeId })),
  undoAgentChange: async (changeId: string): Promise<AgentChange> =>
    changeReply(await send({ type: "undo-agent-change", changeId })),
  saveRuleProposal: async (proposalId: string, rule: string): Promise<AgentChange> =>
    changeReply(await send({ type: "save-rule-proposal", proposalId, rule })),
  refuseRuleProposal: async (proposalId: string): Promise<void> => {
    await acknowledge({ type: "refuse-rule-proposal", proposalId });
  },
  skillCatalog: async (): Promise<SkillCatalog> => {
    const response = await send({ type: "skill-catalog" });

    if (response.type !== "skill-catalog")
      throw new Error("Unexpected response from the local service");

    return response.catalog;
  },
  readSkill: async (
    query: Omit<Extract<SkillCommand, { type: "read-skill" }>, "type">,
  ): Promise<SkillDocument> => {
    const response = await send({ type: "read-skill", ...query });

    if (response.type !== "skill-document")
      throw new Error("Unexpected response from the local service");

    return response.document;
  },
  changeSkills: async (
    command: Exclude<SkillCommand, { type: "skill-catalog" | "read-skill" }>,
  ): Promise<SkillCatalog> => {
    const response = await send(command).finally(() => skillListing.clear());

    if (response.type !== "skill-catalog")
      throw new Error("Unexpected response from the local service");

    return response.catalog;
  },
  marketplace: async (retry = false): Promise<MarketplaceCatalog> =>
    marketplaceReply(await send({ type: "marketplace", retry })),
  changeMarketplace: async (
    command: Exclude<MarketplaceCommand, { type: "marketplace" | "read-marketplace-file" }>,
  ): Promise<MarketplaceCatalog> =>
    marketplaceReply(await send(command).finally(() => skillListing.clear())),
  readMarketplaceFile: async (slug: string, path: string): Promise<string> => {
    const response = await send({ type: "read-marketplace-file", slug, path });

    if (response.type !== "marketplace-file")
      throw new Error("Unexpected response from the local service");

    return response.content;
  },
  piExtensionCatalog: async (): Promise<PiExtensionCatalog> => {
    const response = await send({ type: "pi-extension-catalog" });

    if (response.type !== "pi-extension-catalog")
      throw new Error("Unexpected response from the local service");

    return response.catalog;
  },
  setPiExtensionEnabled: (path: string, enabled: boolean): Promise<PiExtensionCatalog> =>
    piPackageCommand({ type: "set-pi-extension-enabled", path, enabled }),
  interfacePlugins: () => window.chef.plugins(),
  pluginsReady: () => window.chef.pluginsReady(),
  setSafeMode: (on: boolean) => window.chef.setSafeMode(on),
  onManagePlugins: (listener: () => void) => window.chef.onManagePlugins(listener),
  onInspect: (listener: () => void) => window.chef.onInspect(listener),
  onPluginsChanged: (listener: () => void) => window.chef.onPluginsChanged(listener),
  onAnyPluginsChanged: (listener: () => void): (() => void) => {
    const local = window.chef.onPluginsChanged(listener);
    const remote = onServerPush(({ push }) => {
      if (push.type === "plugins-changed") listener();
    });

    return () => {
      local();
      remote();
    };
  },
  pluginUpdates: async (sources: ReadonlyArray<string>): Promise<ReadonlyArray<PluginUpdate>> => {
    const response = await send({ type: "plugin-updates", sources });

    if (response.type !== "plugin-updates")
      throw new Error("The local service returned an unexpected response");

    return response.updates;
  },
  onPluginEvent: (listener: (event: PluginEvent) => void): (() => void) => {
    const local = window.chef.onPluginEvent((event) =>
      listener({ ...event, serverId: localServerId }),
    );

    const remote = onServerPush(({ serverId, push }) => {
      if (push.type === "plugin-event") listener({ ...push, serverId });
    });

    return () => {
      local();
      remote();
    };
  },
  callPlugin: async (
    serverId: string,
    call: { id: string; method: string; input: string; version: string | null },
  ): Promise<string> => {
    const { version, ...command } = call;

    if (serverId === localServerId) {
      const { environment } = await window.chef.connectionState();

      if (environment && !environment.capabilities["plugin-calls"])
        throw new Error("Chef’s local service is older than the app. Restart Chef to update it.");
    }

    const response = await send(
      {
        type: "call-plugin",
        ...command,
        version: serverId === localServerId ? undefined : (version ?? undefined),
      },
      serverId,
    ).catch(async (cause: unknown) => {
      if (serverId === localServerId || !isPluginUnavailable(cause)) throw cause;
      const name = (await desktop.servers()).find((server) => server.id === serverId)?.name;

      throw new RequestError(
        `On ${name ?? "the server"}: ${cause.message}`,
        undefined,
        undefined,
        cause.code,
      );
    });

    if (response.type !== "plugin-result")
      throw new Error("The local service returned an unexpected response");

    return response.output;
  },
  serverPlugins: async (serverId: string): Promise<ServerPlugins> => {
    const response = await send({ type: "plugins" }, serverId);

    if (response.type !== "plugins") throw new Error("The server returned an unexpected response");

    return { plugins: response.plugins, allOff: response.daemonSafeMode != null };
  },
  startDaemonParts: async (): Promise<void> => {
    const response = await send({ type: "set-plugin-safe-mode", on: false }, localServerId);

    if (response.type !== "plugins")
      throw new Error("The local service returned an unexpected response");
  },
  setPluginEnabled: async (id: string, enabled: boolean): Promise<void> => {
    const response = await send({ type: "set-plugin-enabled", id, enabled });

    if (response.type !== "plugins")
      throw new Error("The local service returned an unexpected response");
  },
  setPluginOrder: async (ids: ReadonlyArray<string>): Promise<void> => {
    const response = await send({ type: "set-plugin-order", ids });

    if (response.type !== "plugins")
      throw new Error("The local service returned an unexpected response");
  },
  command: (command: Command, serverId?: string) => {
    selectedMissionId = undefined;

    return send(command, serverId);
  },
  changePiPackages: (
    command: Exclude<
      PiExtensionCommand,
      { type: "pi-extension-catalog" | "set-pi-extension-enabled" }
    >,
  ): Promise<PiExtensionCatalog> => piPackageCommand(command),
  rephrasePrompt: async (
    command: Omit<RephrasePromptCommand, "type">,
  ): Promise<{ prompt: string; mentions: ReadonlyArray<RephrasedMention> }> => {
    const response = await send({ type: "rephrase-prompt", ...command });

    if (response.type !== "prompt-rephrased")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  speechStatus: () => speechReply({ type: "speech-status" }),
  setSpeechSettings: (settings: SpeechSettings, apiKey?: string | null) =>
    speechReply({ type: "set-speech-settings", settings, apiKey }),
  downloadSpeechModel: (model: SpeechModelId) =>
    speechReply({ type: "download-speech-model", model }),
  cancelSpeechDownload: (model: SpeechModelId) =>
    speechReply({ type: "cancel-speech-download", model }),
  removeSpeechModel: (model: SpeechModelId) => speechReply({ type: "remove-speech-model", model }),
  addSpeechModel: (kind: SpeechModelKind, model: HuggingFaceModelId) =>
    speechReply({ type: "add-speech-model", kind, model }),
  searchSpeechModels: async (
    kind: SpeechModelKind,
    query: string,
  ): Promise<ReadonlyArray<FoundSpeechModel>> => {
    const response = await send({ type: "search-speech-models", kind, query });

    if (response.type !== "speech-models-found")
      throw new Error("Unexpected response from the local service");

    return response.models;
  },
  speechServerModels: async (): Promise<ReadonlyArray<string>> => {
    const response = await send({ type: "speech-server-models" });

    if (response.type !== "speech-server-models")
      throw new Error("Unexpected response from the local service");

    return response.models;
  },
  prepareSpeech: async (speaking: boolean): Promise<void> => {
    await send({ type: "prepare-speech", speaking });
  },
  listen: async (listeningId: string, audio: Uint8Array, finish: boolean): Promise<Heard> => {
    const response = await send({ type: "listen", listeningId, audio: toBase64(audio), finish });

    if (response.type !== "heard") throw new Error("Unexpected response from the local service");

    return response.heard;
  },
  stopListening: async (listeningId: string): Promise<void> => {
    await send({ type: "stop-listening", listeningId });
  },
  speak: async (text: string): Promise<string> => {
    const response = await send({ type: "speak", text });

    if (response.type !== "spoken") throw new Error("Unexpected response from the local service");

    return response.audio;
  },
  startLiveCall: async (callId: string, offer: string, name: string): Promise<string> => {
    const response = await send({ type: "start-live-call", callId, offer, name });

    if (response.type !== "live-call-started")
      throw new Error("Unexpected response from the local service");

    return response.answer;
  },
  sayInLiveCall: async (callId: string, text: string): Promise<void> => {
    await send({ type: "say-in-live-call", callId, text });
  },
  endLiveCall: async (callId: string): Promise<void> => {
    await send({ type: "end-live-call", callId });
  },
  suggestPrompt: async (threadId: string): Promise<string | null> => {
    const response = await send({ type: "suggest-prompt", threadId });

    if (response.type !== "prompt-suggested")
      throw new Error("Unexpected response from the local service");

    return response.prompt;
  },
  improveDraft: async (command: Omit<ImproveDraftCommand, "type">): Promise<Snapshot> => {
    const response = await send({ type: "improve-draft", ...command });

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");

    return response.snapshot;
  },
  cancelDraftImprovement: async (requestId: string): Promise<void> => {
    const response = await send({ type: "cancel-draft-improvement", requestId });

    if (response.type !== "draft-improvement-cancelled")
      throw new Error("Unexpected response from the local service");
  },
  generateCommitMessage: async (
    command: Omit<GenerateCommitMessageCommand, "type">,
  ): Promise<string> => {
    const response = await send({ type: "generate-commit-message", ...command });

    if (response.type !== "commit-message-generated")
      throw new Error("Unexpected response from the local service");

    return response.message;
  },
  cancelCommitMessage: async (requestId: string): Promise<void> => {
    const response = await send({ type: "cancel-commit-message", requestId });

    if (response.type !== "commit-message-cancelled")
      throw new Error("Unexpected response from the local service");
  },
  cancelRephrase: async (rephraseId: string, serverId?: string): Promise<void> => {
    const response = await send({ type: "cancel-rephrase", rephraseId }, serverId);

    if (response.type !== "rephrase-cancelled")
      throw new Error("Unexpected response from the local service");
  },
  onTerminalEvent: (listener: (event: TerminalEvent) => void): (() => void) => {
    const local = window.chef.onTerminalEvent((event) =>
      listener(Schema.decodeUnknownSync(TerminalEvent)(event)),
    );

    const remote = onServerPush(({ push }) => {
      if (push.type === "terminal-event") listener(push.event);
    });

    return () => {
      local();
      remote();
    };
  },
  onThreadEvent: (listener: (threadId: string, event: ThreadEvent) => void): (() => void) => {
    const local = window.chef.onThreadEvent((push) =>
      listener(
        Schema.decodeUnknownSync(ThreadId)(push.threadId),
        Schema.decodeUnknownSync(ThreadEvent)(push.event),
      ),
    );

    const remote = onServerPush(({ push }) => {
      if (push.type === "thread-event") listener(push.threadId, push.event);
    });

    return () => {
      local();
      remote();
    };
  },
  tools: async (serverId?: string): Promise<ReadonlyArray<LocalTool>> => {
    const response = await send({ type: "tools" }, serverId);

    if (response.type !== "tools") throw new Error("Unexpected response from the local service");
    return response.tools;
  },
  agentAccountModels: async (agentAccountId: string): Promise<AgentAccountModels> => {
    const response = await send({ type: "agent-account-models", agentAccountId });

    if (response.type !== "agent-account-models")
      throw new Error("Unexpected response from the local service");

    return response.models;
  },
  agentAccountProviders: async (agentAccountId: string): Promise<AgentAccountProviders> => {
    const response = await send({ type: "agent-account-providers", agentAccountId });

    if (response.type !== "agent-account-providers")
      throw new Error("Unexpected response from the local service");

    return response.providers;
  },
  changeAgentAccountProviders: async (
    command: AgentAccountProvidersCommand,
  ): Promise<AgentAccountProviders> => {
    const response = await send(command);

    if (response.type !== "agent-account-providers")
      throw new Error("Unexpected response from the local service");

    return response.providers;
  },
  forgeRepositories: async (query: ForgeQuery, serverId?: string): Promise<ForgePage> => {
    const response = await send({ type: "forge-repositories", query }, serverId);

    if (response.type !== "forge-repositories")
      throw new Error("Unexpected response from the local service");

    return response.page;
  },
  forgeStatus: async (provider: ForgeProvider, serverId?: string): Promise<ForgeStatus> => {
    const response = await send({ type: "forge-status", provider }, serverId);

    if (response.type !== "forge-status")
      throw new Error("Unexpected response from the local service");

    return response.status;
  },
  showInFolder: async (target: string): Promise<void> => {
    if (!Schema.decodeUnknownSync(Schema.Boolean)(await window.chef.showInFolder(target)))
      throw new Error(`Nothing exists at ${target} anymore.`);
  },
  folderLabel: (): string =>
    Match.value(window.chef.platform).pipe(
      Match.when("darwin", () => "Show in Finder"),
      Match.when("win32", () => "Show in Explorer"),
      Match.orElse(() => "Show in folder"),
    ),
  chooseDirectory: async (): Promise<string | null> =>
    Schema.decodeUnknownSync(Schema.NullOr(Schema.String))(await window.chef.chooseDirectory()),
  onSnapshotChange: (listener: (snapshot: Snapshot) => void): (() => void) =>
    window.chef.onSnapshotChange((pushed) => {
      const snapshot = Schema.decodeUnknownSync(Snapshot)(pushed);

      if (snapshot.lastMissionId !== selectedMissionId) selectedMissionId = undefined;
      listener(snapshot);
    }),
  remoteAccess: async (): Promise<{
    listener: RemoteListener;
    offers: ReadonlyArray<PairingOffer>;
    devices: ReadonlyArray<Device>;
  }> => {
    const response = await send({ type: "remote-access" });

    if (response.type !== "remote-access")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  remoteListener: async (): Promise<RemoteListener> => {
    const response = await send({ type: "remote-listener" });

    if (response.type !== "remote-listener")
      throw new Error("Unexpected response from the local service");

    return response.listener;
  },
  enableRemoteListener: async (settings: ListenerSettings): Promise<RemoteListener> => {
    const response = await send({ type: "enable-remote-listener", ...settings });

    if (response.type !== "remote-listener")
      throw new Error("Unexpected response from the local service");

    return response.listener;
  },
  disableRemoteListener: async (): Promise<RemoteListener> => {
    const response = await send({ type: "disable-remote-listener" });

    if (response.type !== "remote-listener")
      throw new Error("Unexpected response from the local service");

    return response.listener;
  },
  startPairing: async (
    scopes: ReadonlyArray<CommandScope>,
  ): Promise<{ offer: PairingOffer; shortCode: string; link: string }> => {
    const response = await send({ type: "start-pairing", scopes });

    if (response.type !== "pairing-started")
      throw new Error("Unexpected response from the local service");

    return { offer: response.offer, shortCode: response.shortCode, link: response.link };
  },
  cancelPairing: async (pairingId: string): Promise<ReadonlyArray<PairingOffer>> => {
    const response = await send({ type: "cancel-pairing", pairingId });

    if (response.type !== "pairing-offers")
      throw new Error("Unexpected response from the local service");

    return response.offers;
  },
  renameDevice: async (deviceId: string, name: string): Promise<ReadonlyArray<Device>> => {
    const response = await send({ type: "rename-device", deviceId, name });

    if (response.type !== "devices") throw new Error("Unexpected response from the local service");
    return response.devices;
  },
  revokeDevice: async (deviceId: string): Promise<ReadonlyArray<Device>> => {
    const response = await send({ type: "revoke-device", deviceId });

    if (response.type !== "devices") throw new Error("Unexpected response from the local service");
    return response.devices;
  },
  onRemoteAccessChange: (listener: (push: RemoteAccessPush) => void): (() => void) =>
    window.chef.onRemoteAccessChange((push) => {
      const decoded = decodeResponse(push);

      if (isPush(decoded) && isRemoteAccessPush(decoded)) listener(decoded);
    }),
  connectionState: (): Promise<ConnectionState> => window.chef.connectionState(),
  onConnectionChange: (
    listener: (state: { connected: boolean }) => void,
    scopedId?: string,
  ): (() => void) => {
    const serverId = scopedId === undefined ? localServerId : unqualify(scopedId).serverId;

    if (serverId === localServerId) return window.chef.onConnectionChange(listener);
    let connected: boolean | undefined;

    return onServersChange((servers) => {
      const now = servers.find((server) => server.id === serverId)?.status === "connected";

      if (now === connected) return;
      const known = connected !== undefined;

      connected = now;

      if (known || !now) listener({ connected: now });
    });
  },
  servers: async (): Promise<ReadonlyArray<ServerInfo>> =>
    decodeServers(await window.chef.servers()),
  onServersChange,
  previewServer: async (input: {
    address: string;
    code: string;
    netbirdHost?: string;
  }): Promise<ServerPreview> => decodeServerPreview(await window.chef.previewServer(input)),
  addServer: async (input: {
    address: string;
    code: string;
    name: string;
    netbirdHost?: string;
  }): Promise<ServerInfo> => decodeServer(await window.chef.addServer(input)),
  renameServer: (id: string, name: string): Promise<void> => window.chef.renameServer(id, name),
  removeServer: (id: string): Promise<void> => window.chef.removeServer(id),
  setServerEnabled: (id: string, enabled: boolean): Promise<void> =>
    window.chef.setServerEnabled(id, enabled),
  retryServer: (id: string): Promise<void> => window.chef.retryServer(id),
  serverSnapshot: async (serverId: string): Promise<Snapshot> => {
    const response = qualify(
      serverId,
      decodeResponse(await window.chef.requestServer(serverId, { type: "snapshot" })),
    );

    if (response.type !== "snapshot") throw new Error(`Unexpected response from the server`);

    return response.snapshot;
  },
  onServerSnapshot: (listener: (serverId: string, snapshot: Snapshot) => void): (() => void) =>
    onServerPush(({ serverId, push }) => {
      if (push.type === "snapshot-changed") listener(serverId, push.snapshot);
    }),
  appUpdate: async (): Promise<AppUpdate> => decodeAppUpdate(await window.chef.appUpdate()),
  onAppUpdateChange: (listener: (update: AppUpdate) => void): (() => void) =>
    window.chef.onAppUpdateChange((update) => listener(decodeAppUpdate(update))),
  checkForAppUpdate: (): void => window.chef.checkForAppUpdate(),
  applyAppUpdate: (): void => window.chef.applyAppUpdate(),
  updatedRelease: async (): Promise<UpdatedRelease | null> =>
    decodeUpdatedRelease(await window.chef.updatedRelease()),
  acknowledgeUpdatedRelease: (): void => window.chef.acknowledgeUpdatedRelease(),
};

export function userMessage(cause: unknown): string {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': Error: /, "")
    : "The request failed. Try again.";
}
