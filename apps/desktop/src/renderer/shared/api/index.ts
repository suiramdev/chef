import {
  type ActivityDay,
  AgentAccountLogin,
  type Bot,
  TerminalEvent,
  ThreadEvent,
  ThreadId,
  type AgentAccountModels,
  type AgentAccountProviders,
  type AgentAccountStatus,
  type ForgeItems,
  type ForgeProvider,
  type ForgeStatus,
  type LocalTool,
  type MessageAttachment,
  type PiExtensionCatalog,
  type PullRequest,
  type Skill,
  type SkillCatalog,
  type SkillDocument,
  type Spending,
  type TerminalSession,
  type WorkspacePullRequest,
  type WorkspaceChanges,
  type WorkspaceEntry,
  type WorkspaceFileDiff,
  type WorkspaceGitAction,
} from "@chef/domain";
import {
  decodeResponse,
  isPush,
  Snapshot,
  type Command,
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
  type BotCommand,
  type CreateProjectCommand,
  type GenerateCommitMessageCommand,
  type ImproveDraftCommand,
  type RephrasedMention,
  type RephrasePromptCommand,
  type StartMissionCommand,
  type SendMessageCommand,
  type MessageDelivery,
  type ForgePage,
  type McpServerCommand,
  type NavigationCommand,
  type ForgeQuery,
  type Reply,
  type RequestField,
  type SkillCommand,
  type SnapshotCommand,
  type TerminalCommand,
  type TerminalReplay,
} from "@chef/protocol";
import { Match, Schema } from "effect";

import { requestCache } from "../lib/request-cache";

export { DesktopStateContext, useBusyMissionIds, useDesktopState, type DesktopView } from "./state";

export type ConnectionState = {
  connected: boolean;
  environment: DaemonEnvironment | null;
  daemonOutdated: boolean;
  incompatible: string | null;
};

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
      request(command: Command): Promise<Reply>;
      chooseDirectory(): Promise<string | null>;
      showInFolder(target: string): Promise<boolean>;
      notify(notification: { missionId: string; title: string; body: string }): void;
      onNotificationClick(listener: (missionId: string) => void): () => void;
      connectionState(): Promise<ConnectionState>;
      onSnapshotChange(listener: (snapshot: Snapshot) => void): () => void;
      onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
      onThreadEvent(listener: (push: { threadId: string; event: ThreadEvent }) => void): () => void;
      onAgentAccountLogin(listener: (login: AgentAccountLogin) => void): () => void;
      onRemoteAccessChange(listener: (push: RemoteAccessPush) => void): () => void;
      onConnectionChange(listener: (state: ConnectionState) => void): () => void;
    };
  }
}

async function send(command: Command): Promise<Reply> {
  const response = decodeResponse(await window.chef.request(command));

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
    command: Extract<BotCommand, { type: "update-bot" | "archive-bot" }>,
  ): Promise<Snapshot> => {
    const response = await send(command);

    if (response.type !== "snapshot") throw new Error("Unexpected response from the local service");
    return response.snapshot;
  },
  request: async (command: SnapshotCommand): Promise<Snapshot> => {
    selectedMissionId = undefined;
    const response = await send(command);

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
  ): Promise<{ projectId: string; snapshot: Snapshot }> => {
    const response = await send(command);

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
  steerQueuedPrompt: (
    missionId: string,
    threadId: string,
    promptId: string,
  ): Promise<MessageDelivery> =>
    acknowledge({ type: "steer-queued-prompt", missionId, threadId, promptId }),
  resumeQueuedPrompts: async (missionId: string, threadId: string): Promise<void> => {
    await acknowledge({ type: "resume-queued-prompts", missionId, threadId });
  },
  clearQueuedPrompts: async (missionId: string, threadId: string): Promise<void> => {
    await acknowledge({ type: "clear-queued-prompts", missionId, threadId });
  },
  removeQueuedPrompt: async (
    missionId: string,
    threadId: string,
    promptId: string,
  ): Promise<void> => {
    await acknowledge({ type: "remove-queued-prompt", missionId, threadId, promptId });
  },
  moveQueuedPrompt: async (
    missionId: string,
    threadId: string,
    promptId: string,
    toIndex: number,
  ): Promise<void> => {
    await acknowledge({ type: "move-queued-prompt", missionId, threadId, promptId, toIndex });
  },
  thread: async (missionId: string, threadId: string, after = 0) => {
    const response = await send({ type: "thread", missionId, threadId, after });

    if (response.type !== "thread-state")
      throw new Error("Unexpected response from the local service");

    return response;
  },
  createThread: async (missionId: string): Promise<string> => {
    const response = await send({ type: "create-thread", missionId });

    if (response.type !== "thread-created")
      throw new Error("Unexpected response from the local service");

    return response.threadId;
  },
  cancelRun: async (missionId: string, threadId: string): Promise<void> => {
    await acknowledge({ type: "cancel-run", missionId, threadId });
  },
  restartConversation: async (missionId: string, conversationId: string): Promise<void> => {
    await acknowledge({ type: "restart-conversation", missionId, conversationId });
  },
  rewindThread: async (missionId: string, threadId: string, messageId: string): Promise<void> => {
    const response = await send({ type: "rewind-thread", missionId, threadId, messageId });

    if (response.type !== "thread-ack")
      throw new Error("Unexpected response from the local service");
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
  spending: async (): Promise<Spending> => {
    const response = await send({ type: "spending" });

    if (response.type !== "spending") throw new Error("Unexpected response from the local service");

    return response.spending;
  },
  forgeItems: async (): Promise<ForgeItems> => {
    const response = await send({ type: "forge-items" });

    if (response.type !== "forge-items")
      throw new Error("Unexpected response from the local service");

    return response.forgeItems;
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
  ): Promise<MessageAttachment> => {
    const response = await send({ type: "stage-attachment", ...command });

    if (response.type !== "attachment-staged")
      throw new Error("Unexpected response from the local service");

    return response.attachment;
  },
  attachmentContent: async (
    missionId: string,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> => {
    const response = await send({ type: "attachment-content", missionId, attachmentId });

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
  listSkills: (maxAge = 0): Promise<ReadonlyArray<Skill>> =>
    skillListing.read("skills", maxAge, async () => {
      const response = await send({ type: "list-skills" });

      if (response.type !== "skills") throw new Error("Unexpected response from the local service");
      return response.skills;
    }),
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
  piExtensionCatalog: async (): Promise<PiExtensionCatalog> => {
    const response = await send({ type: "pi-extension-catalog" });

    if (response.type !== "pi-extension-catalog")
      throw new Error("Unexpected response from the local service");

    return response.catalog;
  },
  setPiExtensionEnabled: (path: string, enabled: boolean): Promise<PiExtensionCatalog> =>
    piPackageCommand({ type: "set-pi-extension-enabled", path, enabled }),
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
  cancelRephrase: async (rephraseId: string): Promise<void> => {
    const response = await send({ type: "cancel-rephrase", rephraseId });

    if (response.type !== "rephrase-cancelled")
      throw new Error("Unexpected response from the local service");
  },
  onTerminalEvent: (listener: (event: TerminalEvent) => void): (() => void) =>
    window.chef.onTerminalEvent((event) =>
      listener(Schema.decodeUnknownSync(TerminalEvent)(event)),
    ),
  onThreadEvent: (listener: (threadId: string, event: ThreadEvent) => void): (() => void) =>
    window.chef.onThreadEvent((push) =>
      listener(
        Schema.decodeUnknownSync(ThreadId)(push.threadId),
        Schema.decodeUnknownSync(ThreadEvent)(push.event),
      ),
    ),
  tools: async (): Promise<ReadonlyArray<LocalTool>> => {
    const response = await send({ type: "tools" });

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
  signOutAgentAccountProvider: async (
    agentAccountId: string,
    providerId: string,
  ): Promise<AgentAccountProviders> => {
    const response = await send({
      type: "sign-out-agent-account-provider",
      agentAccountId,
      providerId,
    });

    if (response.type !== "agent-account-providers")
      throw new Error("Unexpected response from the local service");

    return response.providers;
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
  onConnectionChange: window.chef.onConnectionChange,
};

export function userMessage(cause: unknown): string {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': Error: /, "")
    : "The request failed. Try again.";
}
