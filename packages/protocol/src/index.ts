import {
  ActivityDay,
  Spending,
  attachmentByteLimit,
  attachmentCountLimit,
  WorkspaceEntry,
  MessageAttachment,
  MessageMatch,
  MessageContext,
  MessageReaction,
  Skill,
  SkillCatalog,
  SkillContent,
  SkillDescription,
  SkillDocument,
  SkillName,
  SkillsSource,
  MarketplaceCatalog,
  MarketplaceKind,
  MarketplaceSlug,
  ConnectorUpdate,
  ConnectorUpdates,
  PiExtensionCatalog,
  DaemonSafeMode,
  InstalledPlugin,
  PluginId,
  PluginUpdate,
  PiPackageSource,
  ThreadEvent,
  ThreadId,
  AgentAccount,
  AgentAccountLogin,
  AgentAccountProviders,
  AgentAccountStatus,
  AgentChange,
  AgentRuleText,
  AgentMemoryFile,
  AgentMemoryName,
  agentMemoryFileLimit,
  Bot,
  BotId,
  McpExposure,
  McpHeaderName,
  McpHttpTransport,
  McpServer,
  McpServerName,
  McpStdioTransport,
  McpVariableName,
  CookAssistantTurn,
  CookTranscriptMessage,
  cookTranscriptMessageLimit,
  EffortLevel,
  EngineCapabilities,
  AiReview,
  ChosenModel,
  guideQuestionLimit,
  ReadingGuide,
  aiFindingLimit,
  aiFindingReasonLimit,
  aiReviewNoteLimit,
  ApprovalMode,
  ForgeHost,
  ForgeHostname,
  ForgeComparison,
  ForgeItemAction,
  ForgeItemDetail,
  ForgeItemFile,
  ForgeItems,
  ForgeItemKind,
  ForgeItemScope,
  ForgeItemTarget,
  ForgeRepositoryChoices,
  ForgeRepositoryTarget,
  ForgeReviewComment,
  forgeReviewCommentLimit,
  ForgeProvider,
  ForgeRepository,
  ForgeStatus,
  AgentAccountModels,
  ModelProviderId,
  ModelProviderLoginMethod,
  ModelFallbacks,
  ProviderAccountId,
  ProviderAccountName,
  AgentAccountSettings,
  ModelId,
  LocalTool,
  Machine,
  MachineName,
  Project,
  ProjectId,
  ProjectImage,
  ProjectName,
  DiffSession,
  Draft,
  DraftAssist,
  DraftId,
  Session,
  TerminalEvent,
  TerminalSession,
  Mission,
  Thread,
  UUID,
  MissionActivity,
  WaitingApproval,
  AgentCredential,
  CredentialAudience,
  CredentialHolders,
  CredentialLabel,
  CredentialName,
  AgentChatActivity,
  MissionId,
  PullRequest,
  PullRequestMergeMethod,
  PullRequestWatch,
  RephraseSettings,
  HuggingFaceModelId,
  ListeningModelId,
  SpeakingModelId,
  SpeechLanguage,
  SpeechSettings,
  ThreadSettings,
  HeldMessage,
  WorkspacePullRequest,
  WorkspaceChanges,
  WorkspaceDirectoryEntry,
  WorkspaceFile,
  WorkspaceFileDiff,
  WorkspaceFileSave,
  workspaceTextByteLimit,
  WorkspaceGitAction,
  WorktreeSetup,
} from "@chef/domain";
import { Schema, Struct } from "effect";

export const SnapshotAgentAccount = Schema.Struct({
  ...AgentAccount.fields,
  capabilities: Schema.optional(EngineCapabilities),
});

export type SnapshotAgentAccount = typeof SnapshotAgentAccount.Type;

export const Snapshot = Schema.Struct({
  revision: Schema.Int,
  machine: Machine,
  projects: Schema.Array(Project),
  agentAccounts: Schema.Array(SnapshotAgentAccount),
  missions: Schema.Array(Mission),
  threads: Schema.Array(Thread),
  sessions: Schema.Array(Session),
  drafts: Schema.Array(Draft),
  draftAssists: Schema.Array(DraftAssist),
  activity: Schema.Array(MissionActivity),
  chatActivity: Schema.Array(AgentChatActivity),
  waitingApprovals: Schema.Array(WaitingApproval),
  compactingThreadIds: Schema.optional(Schema.Array(ThreadId)),
  lastProjectId: Schema.NullOr(ProjectId),
  lastMissionId: Schema.NullOr(MissionId),
  projectsDirectory: Schema.String,
  disabledForgeHosts: Schema.Array(ForgeHost),
  agentAccountSettings: Schema.Array(AgentAccountSettings),
  rephraseSettings: RephraseSettings,
  threadSettings: ThreadSettings,
  heldMessages: Schema.Array(HeldMessage),
  pullRequestWatches: Schema.Array(PullRequestWatch),
  bots: Schema.Array(Bot),
  defaultBotId: Schema.NullOr(BotId),
  mcpServers: Schema.Array(McpServer),
  credentials: Schema.optional(Schema.Array(AgentCredential)),
  connectorUpdates: Schema.optional(ConnectorUpdates),
  marketplaceRevision: Schema.optional(Schema.String),
  keepAwakeUnavailable: Schema.optional(Schema.String),
});

export type Snapshot = typeof Snapshot.Type;

const BotPatch = {
  name: Schema.optional(Bot.fields.name),
  title: Schema.optional(Bot.fields.title),
  description: Schema.optional(Bot.fields.description),
  instructions: Schema.optional(Bot.fields.instructions),
  image: Schema.optional(Bot.fields.image),
  avatar: Schema.optional(Bot.fields.avatar),
  harnessId: Schema.optional(Bot.fields.harnessId),
  agentAccountId: Schema.optional(Bot.fields.agentAccountId),
  model: Schema.optional(Bot.fields.model),
  effort: Schema.optional(Bot.fields.effort),
  approvalMode: Schema.optional(Bot.fields.approvalMode),
  skills: Schema.optional(Bot.fields.skills),
  mcpServers: Schema.optional(Bot.fields.mcpServers),
  availability: Schema.optional(Bot.fields.availability),
};

export const BotCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("create-bot"),
    ...BotPatch,
    name: Bot.fields.name,
    title: Bot.fields.title,
    description: Bot.fields.description,
    instructions: Bot.fields.instructions,
    harnessId: Bot.fields.harnessId,
    approvalMode: Bot.fields.approvalMode,
    availability: Bot.fields.availability,
  }),
  Schema.Struct({ type: Schema.Literal("update-bot"), botId: BotId, ...BotPatch }),
  Schema.Struct({ type: Schema.Literal("archive-bot"), botId: BotId, archived: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("delete-bot"), botId: BotId }),
  Schema.Struct({ type: Schema.Literal("reorder-bots"), botIds: Schema.Array(BotId) }),
  Schema.Struct({ type: Schema.Literal("list-bots") }),
  Schema.Struct({ type: Schema.Literal("set-default-bot"), botId: Schema.NullOr(BotId) }),
]);

export type BotCommand = typeof BotCommand.Type;

export const AgentLearningCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("agent-memory"), botId: BotId }),
  Schema.Struct({
    type: Schema.Literal("save-agent-memory"),
    botId: BotId,
    name: AgentMemoryName,
    content: Schema.String.check(Schema.isMaxLength(agentMemoryFileLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("delete-agent-memory"),
    botId: BotId,
    name: AgentMemoryName,
  }),
  Schema.Struct({ type: Schema.Literal("agent-change"), changeId: UUID }),
  Schema.Struct({ type: Schema.Literal("undo-agent-change"), changeId: UUID }),
  Schema.Struct({
    type: Schema.Literal("save-rule-proposal"),
    proposalId: UUID,
    rule: AgentRuleText,
  }),
  Schema.Struct({ type: Schema.Literal("refuse-rule-proposal"), proposalId: UUID }),
]);

export type AgentLearningCommand = typeof AgentLearningCommand.Type;

const McpSecretValue = Schema.NullOr(Schema.String.check(Schema.isMaxLength(16_384)));

export const McpTransportInput = Schema.Union([
  Schema.Struct({
    ...McpStdioTransport.fields,
    env: Schema.Array(Schema.Struct({ name: McpVariableName, value: McpSecretValue })).check(
      Schema.isMaxLength(128),
    ),
  }),
  Schema.Struct({
    ...McpHttpTransport.fields,
    headers: Schema.Array(Schema.Struct({ name: McpHeaderName, value: McpSecretValue })).check(
      Schema.isMaxLength(128),
    ),
  }),
]);

export type McpTransportInput = typeof McpTransportInput.Type;

const McpServerInput = {
  name: McpServerName,
  description: McpServer.fields.description,
  transport: McpTransportInput,
  exposure: McpExposure,
};

export const McpServerCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("list-mcp-servers") }),
  Schema.Struct({
    type: Schema.Literal("create-mcp-server"),
    ...McpServerInput,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("update-mcp-server"), ...McpServerInput }),
  Schema.Struct({ type: Schema.Literal("remove-mcp-server"), name: McpServerName }),
  Schema.Struct({
    type: Schema.Literal("set-mcp-server-enabled"),
    name: McpServerName,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("check-mcp-server"), name: McpServerName }),
  Schema.Struct({ type: Schema.Literal("sign-in-mcp-server"), name: McpServerName }),
  Schema.Struct({ type: Schema.Literal("cancel-mcp-server-sign-in"), name: McpServerName }),
  Schema.Struct({ type: Schema.Literal("sign-out-mcp-server"), name: McpServerName }),
  Schema.Struct({ type: Schema.Literal("connect-connector"), slug: MarketplaceSlug }),
  Schema.Struct({
    type: Schema.Literal("accept-connector-update"),
    name: McpServerName,
    update: ConnectorUpdate,
  }),
  Schema.Struct({ type: Schema.Literal("set-connector-updates"), automatic: Schema.Boolean }),
]);

export type McpServerCommand = typeof McpServerCommand.Type;

export const RepositorySource = Schema.Union([
  Schema.Struct({ type: Schema.Literal("local"), path: Schema.NonEmptyString }),
  Schema.Struct({
    type: Schema.Literal("clone"),
    provider: Schema.Union([Schema.Literal("git"), ForgeProvider]),
    url: Schema.NonEmptyString,
  }),
]);

export type RepositorySource = typeof RepositorySource.Type;

const RepositorySources = Schema.Array(RepositorySource).check(Schema.isMaxLength(20));

export const SnapshotCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("snapshot") }),
  Schema.Struct({ type: Schema.Literal("rename-machine"), name: MachineName }),
  Schema.Struct({
    type: Schema.Literal("rename-project"),
    projectId: ProjectId,
    name: ProjectName,
  }),
  Schema.Struct({
    type: Schema.Literal("attach-repositories"),
    projectId: ProjectId,
    sources: RepositorySources.check(Schema.isMinLength(1)),
  }),
  Schema.Struct({
    type: Schema.Literal("relocate-repository"),
    projectId: ProjectId,
    repositoryId: UUID,
    path: Schema.NonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("set-repository-base-branch"),
    projectId: ProjectId,
    repositoryId: UUID,
    branch: Schema.NullOr(Schema.NonEmptyString),
  }),
  Schema.Struct({
    type: Schema.Literal("set-repository-worktree-setup"),
    projectId: ProjectId,
    repositoryId: UUID,
    setup: Schema.NullOr(WorktreeSetup),
  }),
  Schema.Struct({
    type: Schema.Literal("set-project-image"),
    projectId: ProjectId,
    image: Schema.NullOr(ProjectImage),
  }),
  Schema.Struct({
    type: Schema.Literal("set-project-archived"),
    projectId: ProjectId,
    archived: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("delete-project"), projectId: ProjectId }),
  Schema.Struct({
    type: Schema.Literal("save-credential"),
    name: CredentialName,
    label: CredentialLabel,
    value: Schema.String,
    holderIds: CredentialHolders,
  }),
  Schema.Struct({
    type: Schema.Literal("update-credential"),
    credentialId: UUID,
    name: CredentialName,
    label: CredentialLabel,
    value: Schema.NullOr(Schema.String),
    holderIds: CredentialHolders,
  }),
  Schema.Struct({ type: Schema.Literal("delete-credential"), credentialId: UUID }),
  Schema.Struct({ type: Schema.Literal("select-project"), projectId: Schema.NullOr(ProjectId) }),
  Schema.Struct({
    type: Schema.Literal("rename-mission"),
    missionId: MissionId,
    name: Mission.fields.name,
  }),
  Schema.Struct({
    type: Schema.Literal("set-mission-archived"),
    missionId: MissionId,
    archived: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("hand-off-mission"),
    missionId: MissionId,
    ownerBotId: Schema.NullOr(BotId),
  }),
  Schema.Struct({
    type: Schema.Literal("set-mission-watch-pull-requests"),
    missionId: MissionId,
    watch: Schema.NullOr(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal("prune-archived-missions"),
    olderThanHours: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  Schema.Struct({ type: Schema.Literal("delete-mission"), missionId: MissionId }),
  Schema.Struct({
    type: Schema.Literal("restore-archived-missions"),
    missionIds: Schema.NonEmptyArray(MissionId),
  }),
  Schema.Struct({
    type: Schema.Literal("delete-archived-missions"),
    missionIds: Schema.NonEmptyArray(MissionId),
  }),
  Schema.Struct({
    type: Schema.Literal("open-diff"),
    missionId: MissionId,
    repositoryId: UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("select-diff-file"),
    sessionId: UUID,
    file: DiffSession.fields.file,
  }),
  Schema.Struct({
    type: Schema.Literal("set-forge-host-enabled"),
    host: ForgeHost,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-models"),
    agentAccountId: UUID,
    models: AgentAccountSettings.fields.models,
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-default"),
    agentAccountId: UUID,
    model: AgentAccountSettings.fields.defaultModel,
    effort: AgentAccountSettings.fields.defaultEffort,
    effortAuto: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({ type: Schema.Literal("set-rephrase-settings"), settings: RephraseSettings }),
  Schema.Struct({
    type: Schema.Literal("set-thread-settings"),
    settings: ThreadSettings,
  }),
  Schema.Struct({
    type: Schema.Literal("create-draft"),
    projectId: ProjectId,
    ...Struct.pick(Draft.fields, ["title", "body"]),
  }),
  Schema.Struct({
    type: Schema.Literal("update-draft"),
    draftId: DraftId,
    ...Struct.pick(Draft.fields, ["title", "body"]),
  }),
  Schema.Struct({ type: Schema.Literal("delete-draft"), draftId: DraftId }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-title-model"),
    agentAccountId: UUID,
    model: AgentAccountSettings.fields.titleModel,
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-exploration-model"),
    agentAccountId: UUID,
    model: Schema.NullOr(ModelId),
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-auto-effort-ceiling"),
    agentAccountId: UUID,
    ceiling: Schema.NullOr(EffortLevel),
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-fallbacks"),
    agentAccountId: UUID,
    fallbacks: ModelFallbacks,
  }),
]);

export type SnapshotCommand = typeof SnapshotCommand.Type;

// SAFETY: these writes only record where the user is and what they have read; they reply with an ack, and any visible change follows as a coalesced snapshot-changed push, so switching Missions never reads or sends a full snapshot per request.
export const NavigationCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("select-mission"), missionId: MissionId }),
  Schema.Struct({
    type: Schema.Literal("set-mission-read"),
    missionId: MissionId,
    read: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("set-thread-read"),
    missionId: Schema.NullOr(MissionId),
    threadId: ThreadId,
    read: Schema.Boolean,
  }),
]);

export type NavigationCommand = typeof NavigationCommand.Type;

export const CreateProjectCommand = Schema.Struct({
  type: Schema.Literal("create-project"),
  name: ProjectName,
  sources: RepositorySources,
});

export type CreateProjectCommand = typeof CreateProjectCommand.Type;

const ThreadPrompt = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(16384));

export const PromptContext = Schema.Struct({
  mentions: MessageContext.fields.mentions,
  attachmentIds: Schema.Array(UUID).check(Schema.isMaxLength(attachmentCountLimit)),
  reaction: MessageContext.fields.reaction,
  spoken: MessageContext.fields.spoken,
});

export type PromptContext = typeof PromptContext.Type;

export const messageQueryLimit = 256;

export const requestPayloadLimit = Math.ceil((attachmentByteLimit * 4) / 3) + 64 * 1024;

export const StartMissionCommand = Schema.Struct({
  type: Schema.Literal("start-mission"),
  projectId: Schema.NullOr(ProjectId),
  agentAccountId: UUID,
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  effortAuto: Schema.optional(Schema.Boolean),
  approvalMode: ApprovalMode,
  mode: Schema.Literals(["worktree", "checkout"]),
  prompt: ThreadPrompt,
  context: PromptContext,
  ownerBotId: Schema.optional(Schema.NullOr(BotId)),
  draftId: Schema.optional(DraftId),
  baseBranches: Schema.optional(
    Schema.Array(Schema.Struct({ repositoryId: UUID, branch: Schema.NonEmptyString })),
  ),
  existingBranches: Schema.optional(
    Schema.Array(Schema.Struct({ repositoryId: UUID, branch: Schema.NonEmptyString })),
  ),
});

export type StartMissionCommand = typeof StartMissionCommand.Type;

// SAFETY: commands omitting threadId address the Mission's primary thread, whose id is the Mission id.
const ThreadTarget = {
  missionId: UUID,
  threadId: Schema.optional(ThreadId),
};

export const SendMessageCommand = Schema.Struct({
  type: Schema.Literal("send-message"),
  ...ThreadTarget,
  prompt: ThreadPrompt,
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  effortAuto: Schema.optional(Schema.Boolean),
  approvalMode: ApprovalMode,
  context: PromptContext,
});

export type SendMessageCommand = typeof SendMessageCommand.Type;

export const SendAgentMessageCommand = Schema.Struct({
  type: Schema.Literal("send-agent-message"),
  botId: BotId,
  prompt: ThreadPrompt,
  context: PromptContext,
});

export type SendAgentMessageCommand = typeof SendAgentMessageCommand.Type;

const RunTarget = {
  missionId: Schema.NullOr(UUID),
  threadId: Schema.optional(ThreadId),
};

export const MessageDelivery = Schema.Literals(["started", "steered", "held"]);

export type MessageDelivery = typeof MessageDelivery.Type;

export const ReactToMessageCommand = Schema.Struct({
  type: Schema.Literal("react-to-message"),
  ...RunTarget,
  ...MessageReaction.fields,
});

export type ReactToMessageCommand = typeof ReactToMessageCommand.Type;

export const RemoveReactionCommand = Schema.Struct({
  type: Schema.Literal("remove-reaction"),
  ...RunTarget,
  ...MessageReaction.fields,
});

export type RemoveReactionCommand = typeof RemoveReactionCommand.Type;

export const ThreadCommand = Schema.Union([
  ReactToMessageCommand,
  RemoveReactionCommand,
  StartMissionCommand,
  SendMessageCommand,
  SendAgentMessageCommand,
  Schema.Struct({
    type: Schema.Literal("thread"),
    ...ThreadTarget,
    after: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  }),
  Schema.Struct({
    type: Schema.Literal("agent-chat"),
    botId: BotId,
    before: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  }),
  Schema.Struct({
    type: Schema.Literal("search-messages"),
    query: Schema.String.check(Schema.isMaxLength(messageQueryLimit)),
    missionsOnly: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({ type: Schema.Literal("cancel-run"), ...RunTarget }),
  Schema.Struct({ type: Schema.Literal("rewind-thread"), ...ThreadTarget, messageId: UUID }),
  Schema.Struct({ type: Schema.Literal("fork-mission"), ...ThreadTarget, messageId: UUID }),
  Schema.Struct({
    type: Schema.Literal("respond-approval"),
    ...RunTarget,
    approvalId: Schema.String,
    decision: Schema.Literals(["allow", "deny"]),
    answers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    credentials: Schema.optional(
      Schema.Struct({
        values: Schema.Record(Schema.String, Schema.String),
        audience: CredentialAudience,
      }),
    ),
    scope: Schema.optional(Schema.Literals(["once", "always"])),
  }),
  Schema.Struct({ type: Schema.Literal("agent-account-status"), agentAccountId: UUID }),
]);

export type ThreadCommand = typeof ThreadCommand.Type;

export const speechSampleRate = 16_000;

export const speechAudioLimit = 30 * speechSampleRate * 2;

export const spokenTextLimit = 1000;

export const liveOfferLimit = 64 * 1024;

export const liveSpeechLimit = 4000;

export const SpeechModelId = Schema.Union([ListeningModelId, SpeakingModelId]);

export type SpeechModelId = typeof SpeechModelId.Type;

export const SpeechModelKind = Schema.Literals(["listening", "speaking"]);

export type SpeechModelKind = typeof SpeechModelKind.Type;

export const SpeechModel = Schema.Struct({
  id: SpeechModelId,
  kind: SpeechModelKind,
  name: Schema.String,
  summary: Schema.String,
  languages: Schema.Array(SpeechLanguage),
  voices: Schema.Int,
  size: Schema.Int,
  received: Schema.Int,
  added: Schema.Boolean,
  state: Schema.Literals(["missing", "downloading", "checking", "ready"]),
  problem: Schema.NullOr(Schema.String),
});

export type SpeechModel = typeof SpeechModel.Type;

export const FoundSpeechModel = Schema.Struct({
  id: HuggingFaceModelId,
  size: Schema.Int,
  downloads: Schema.Int,
  license: Schema.NullOr(Schema.String),
  languages: Schema.Array(SpeechLanguage),
  problem: Schema.NullOr(Schema.String),
});

export type FoundSpeechModel = typeof FoundSpeechModel.Type;

export const SpeechStatus = Schema.Struct({
  settings: SpeechSettings,
  hasApiKey: Schema.Boolean,
  ready: Schema.Boolean,
  models: Schema.Array(SpeechModel),
});

export type SpeechStatus = typeof SpeechStatus.Type;

export const Heard = Schema.Struct({
  text: Schema.String,
  speaking: Schema.Boolean,
  spokenMs: Schema.Int,
  noise: Schema.Boolean,
  ended: Schema.Boolean,
});

export type Heard = typeof Heard.Type;

export const SpeechCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("speech-status") }),
  Schema.Struct({
    type: Schema.Literal("set-speech-settings"),
    settings: SpeechSettings,
    apiKey: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(4096)))),
  }),
  Schema.Struct({ type: Schema.Literal("download-speech-model"), model: SpeechModelId }),
  Schema.Struct({ type: Schema.Literal("cancel-speech-download"), model: SpeechModelId }),
  Schema.Struct({ type: Schema.Literal("remove-speech-model"), model: SpeechModelId }),
  Schema.Struct({
    type: Schema.Literal("search-speech-models"),
    kind: SpeechModelKind,
    query: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(200)),
  }),
  Schema.Struct({
    type: Schema.Literal("add-speech-model"),
    kind: SpeechModelKind,
    model: HuggingFaceModelId,
  }),
  Schema.Struct({ type: Schema.Literal("speech-server-models") }),
  Schema.Struct({ type: Schema.Literal("prepare-speech"), speaking: Schema.Boolean }),
  Schema.Struct({
    type: Schema.Literal("listen"),
    listeningId: UUID,
    audio: Schema.String.check(Schema.isMaxLength(Math.ceil(speechAudioLimit / 3) * 4)),
    finish: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("stop-listening"), listeningId: UUID }),
  Schema.Struct({
    type: Schema.Literal("speak"),
    text: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(spokenTextLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("start-live-call"),
    callId: UUID,
    offer: Schema.String.check(Schema.isMaxLength(liveOfferLimit)),
    name: Schema.NonEmptyString.check(Schema.isMaxLength(200)),
  }),
  Schema.Struct({
    type: Schema.Literal("say-in-live-call"),
    callId: UUID,
    text: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(liveSpeechLimit)),
  }),
  Schema.Struct({ type: Schema.Literal("end-live-call"), callId: UUID }),
]);

export type SpeechCommand = typeof SpeechCommand.Type;

export const RephrasePromptCommand = Schema.Struct({
  type: Schema.Literal("rephrase-prompt"),
  rephraseId: UUID,
  agentAccountId: UUID,
  prompt: ThreadPrompt,
  context: PromptContext,
});

export type RephrasePromptCommand = typeof RephrasePromptCommand.Type;

export const SuggestPromptCommand = Schema.Struct({
  type: Schema.Literal("suggest-prompt"),
  threadId: ThreadId,
});

export type SuggestPromptCommand = typeof SuggestPromptCommand.Type;

export const ImproveDraftCommand = Schema.Struct({
  type: Schema.Literal("improve-draft"),
  requestId: UUID,
  draftId: DraftId,
  projectId: ProjectId,
  agentAccountId: UUID,
  title: Draft.fields.title,
  model: Schema.optional(Schema.NullOr(ModelId)),
  effort: Schema.optional(Schema.NullOr(EffortLevel)),
  body: Draft.fields.body,
  selection: Schema.NullOr(Draft.fields.body),
  instruction: ThreadPrompt,
  context: Schema.optional(PromptContext),
});

export type ImproveDraftCommand = typeof ImproveDraftCommand.Type;

export const GenerateCommitMessageCommand = Schema.Struct({
  type: Schema.Literal("generate-commit-message"),
  requestId: UUID,
  missionId: UUID,
  repositoryId: UUID,
  draft: Schema.String.check(Schema.isMaxLength(65_536)),
});

export type GenerateCommitMessageCommand = typeof GenerateCommitMessageCommand.Type;

export const CookAssistantTurnCommand = Schema.Struct({
  type: Schema.Literal("cook-assistant-turn"),
  requestId: UUID,
  transcript: Schema.Array(CookTranscriptMessage).check(
    Schema.isMaxLength(cookTranscriptMessageLimit),
  ),
});

export type CookAssistantTurnCommand = typeof CookAssistantTurnCommand.Type;

export const RephrasedMention = Schema.Struct({
  start: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  end: Schema.Int.check(Schema.isGreaterThan(0)),
  source: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export type RephrasedMention = typeof RephrasedMention.Type;

export const AgentAccountLoginAnswer = Schema.String.check(Schema.isMaxLength(65_536));

export const AgentAccountLoginCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("start-agent-account-login"),
    agentAccountId: UUID,
    provider: Schema.Struct({ providerId: ModelProviderId, method: ModelProviderLoginMethod }),
    account: Schema.optional(
      Schema.Union([
        Schema.Struct({ type: Schema.Literal("existing"), id: ProviderAccountId }),
        Schema.Struct({ type: Schema.Literal("new"), name: ProviderAccountName }),
      ]),
    ),
  }),
  Schema.Struct({
    type: Schema.Literal("answer-agent-account-login-prompt"),
    agentAccountId: UUID,
    promptId: Schema.String,
    value: AgentAccountLoginAnswer,
  }),
  Schema.Struct({
    type: Schema.Literal("cancel-agent-account-login"),
    agentAccountId: UUID,
  }),
]);

export type AgentAccountLoginCommand = typeof AgentAccountLoginCommand.Type;

export const AgentAccountProvidersCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("agent-account-providers"), agentAccountId: UUID }),
  Schema.Struct({
    type: Schema.Literal("sign-out-agent-account-provider"),
    agentAccountId: UUID,
    providerId: ModelProviderId,
    accountId: Schema.optional(ProviderAccountId),
  }),
  Schema.Struct({
    type: Schema.Literal("refresh-provider-usage"),
    agentAccountId: UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("update-provider-account"),
    agentAccountId: UUID,
    accountId: ProviderAccountId,
    name: Schema.optional(ProviderAccountName),
    paused: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal("order-provider-accounts"),
    agentAccountId: UUID,
    providerId: ModelProviderId,
    accountIds: Schema.Array(ProviderAccountId),
  }),
]);

export type AgentAccountProvidersCommand = typeof AgentAccountProvidersCommand.Type;

export const ForgeQuery = Schema.Struct({
  provider: ForgeProvider,
  hostname: ForgeHostname,
  page: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
});

export type ForgeQuery = typeof ForgeQuery.Type;

export const ForgePage = Schema.Struct({
  account: Schema.String,
  repositories: Schema.Array(ForgeRepository),
  nextPage: Schema.NullOr(Schema.Int),
});

export type ForgePage = typeof ForgePage.Type;

export const terminalInputLimit = 8192;

export const pullRequestDescriptionLimit = 8000;

const TerminalCursor = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const TerminalSize = {
  cols: Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: 500 })),
  rows: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 300 })),
};

export const TerminalCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("open-terminal"),
    missionId: UUID,
    repositoryId: Schema.optional(UUID),
    ...TerminalSize,
  }),
  Schema.Struct({
    type: Schema.Literal("attach-terminal"),
    sessionId: UUID,
    after: TerminalCursor,
    through: Schema.optional(TerminalCursor),
  }),
  Schema.Struct({
    type: Schema.Literal("terminal-input"),
    sessionId: UUID,
    data: Schema.String.check(Schema.isMaxLength(terminalInputLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("terminal-resize"),
    sessionId: UUID,
    ...TerminalSize,
  }),
  Schema.Struct({ type: Schema.Literal("terminate-terminal"), sessionId: UUID }),
]);

export type TerminalCommand = typeof TerminalCommand.Type;

export const TerminalReplay = Schema.Struct({
  session: TerminalSession,
  events: Schema.Array(TerminalEvent),
  cursor: TerminalCursor,
  watermark: TerminalCursor,
});

export type TerminalReplay = typeof TerminalReplay.Type;

export const SkillListScope = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("project"),
    projectId: ProjectId,
    missionId: Schema.NullOr(UUID),
  }),
  Schema.Struct({ type: Schema.Literal("all-projects") }),
]);

export type SkillListScope = typeof SkillListScope.Type;

export const SkillCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("skill-catalog") }),
  Schema.Struct({ type: Schema.Literal("read-skill"), name: SkillName }),
  Schema.Struct({
    type: Schema.Literal("create-skill"),
    name: SkillName,
    description: SkillDescription,
    content: SkillContent,
  }),
  Schema.Struct({
    type: Schema.Literal("update-skill"),
    name: SkillName,
    description: SkillDescription,
    content: SkillContent,
  }),
  Schema.Struct({ type: Schema.Literal("delete-skill"), name: SkillName }),
  Schema.Struct({ type: Schema.Literal("install-skill"), source: SkillsSource }),
  Schema.Struct({
    type: Schema.Literal("add-skill-folder"),
    path: Schema.NonEmptyString.check(Schema.isMaxLength(4096)),
  }),
  Schema.Struct({
    type: Schema.Literal("update-skills"),
    names: Schema.Array(SkillName).check(Schema.isMaxLength(200)),
  }),
  Schema.Struct({ type: Schema.Literal("remove-skill"), name: SkillName }),
  Schema.Struct({
    type: Schema.Literal("set-skill-enabled"),
    directory: Schema.NonEmptyString.check(Schema.isMaxLength(4096)),
    enabled: Schema.Boolean,
  }),
]);

export type SkillCommand = typeof SkillCommand.Type;

export const PiExtensionCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("pi-extension-catalog") }),
  Schema.Struct({
    type: Schema.Literal("set-pi-extension-enabled"),
    path: Schema.NonEmptyString.check(Schema.isMaxLength(4096)),
    enabled: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("install-pi-package"), source: PiPackageSource }),
  Schema.Struct({
    type: Schema.Literal("remove-pi-package"),
    source: PiPackageSource,
    deleteData: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal("update-pi-packages"),
    sources: Schema.Array(PiPackageSource).check(Schema.isMaxLength(200)),
  }),
  Schema.Struct({ type: Schema.Literal("check-pi-package-updates") }),
]);

export type PiExtensionCommand = typeof PiExtensionCommand.Type;

export const PluginCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("plugins") }),
  Schema.Struct({
    type: Schema.Literal("set-plugin-enabled"),
    id: PluginId,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("set-plugin-order"),
    ids: Schema.Array(PluginId),
  }),
  Schema.Struct({
    type: Schema.Literal("plugin-file"),
    id: PluginId,
    digest: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
    path: Schema.NonEmptyString.check(Schema.isMaxLength(1024)),
  }),
  Schema.Struct({
    type: Schema.Literal("call-plugin"),
    id: PluginId,
    method: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
    input: Schema.String,
    version: Schema.optional(Schema.String.check(Schema.isMaxLength(256))),
  }),
  Schema.Struct({ type: Schema.Literal("set-plugin-safe-mode"), on: Schema.Boolean }),
  Schema.Struct({
    type: Schema.Literal("plugin-updates"),
    sources: Schema.Array(PiPackageSource).check(Schema.isMaxLength(200)),
  }),
]);

export type PluginCommand = typeof PluginCommand.Type;

const MarketplaceTarget = { kind: MarketplaceKind, slug: MarketplaceSlug };

export const MarketplaceCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("marketplace"),
    retry: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal("read-marketplace-file"),
    slug: MarketplaceSlug,
    path: Schema.NonEmptyString.check(Schema.isMaxLength(1024)),
  }),
  Schema.Struct({
    type: Schema.Literal("install-marketplace-entry"),
    ...MarketplaceTarget,
    name: Schema.optional(Bot.fields.name),
  }),
  Schema.Struct({
    type: Schema.Literal("update-marketplace-entry"),
    ...MarketplaceTarget,
    edits: Schema.Literals(["keep", "replace"]),
  }),
  Schema.Struct({
    type: Schema.Literal("remove-marketplace-entry"),
    ...MarketplaceTarget,
    alsoRemove: Schema.Array(MarketplaceSlug).check(Schema.isMaxLength(64)),
  }),
]);

export type MarketplaceCommand = typeof MarketplaceCommand.Type;

export const OpenPullRequestCommand = Schema.Struct({
  type: Schema.Literal("open-pull-request"),
  repository: ForgeRepositoryTarget,
  base: Schema.NonEmptyString,
  head: Schema.NonEmptyString,
  title: Schema.String,
  body: Schema.String,
  draft: Schema.Boolean,
  reviewers: Schema.Array(Schema.NonEmptyString).check(Schema.isMaxLength(100)),
  assignees: Schema.Array(Schema.NonEmptyString).check(Schema.isMaxLength(100)),
  labels: Schema.Array(Schema.NonEmptyString).check(Schema.isMaxLength(100)),
  milestone: Schema.NullOr(Schema.NonEmptyString),
});

export type OpenPullRequestCommand = typeof OpenPullRequestCommand.Type;

export const WritePullRequestCommand = Schema.Struct({
  type: Schema.Literal("write-pull-request"),
  requestId: UUID,
  repository: ForgeRepositoryTarget,
  base: Schema.NonEmptyString,
  head: Schema.NonEmptyString,
  title: Schema.String.check(Schema.isMaxLength(1024)),
  body: Schema.String.check(Schema.isMaxLength(65536)),
});

export type WritePullRequestCommand = typeof WritePullRequestCommand.Type;

export const protocolVersion = 11;

export const CommandScope = Schema.Literals(["read", "operate", "git", "terminal", "admin"]);

export type CommandScope = typeof CommandScope.Type;

export const ClientKind = Schema.Literals(["desktop", "mobile", "cli"]);

export type ClientKind = typeof ClientKind.Type;

export const HelloCommand = Schema.Struct({
  type: Schema.Literal("hello"),
  protocolVersion: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  client: Schema.Struct({
    kind: ClientKind,
    version: Schema.String.check(Schema.isMaxLength(64)),
  }),
  accepts: Schema.optional(Schema.Array(Schema.String)),
});

export type HelloCommand = typeof HelloCommand.Type;

export const Capabilities = Schema.Record(
  Schema.String,
  Schema.Union([Schema.Boolean, Schema.Number]),
);

export type Capabilities = typeof Capabilities.Type;

export const DeviceName = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(64));

export type DeviceName = typeof DeviceName.Type;

export const DeviceScopes = Schema.Array(CommandScope).check(
  Schema.isMaxLength(CommandScope.literals.length),
);

export const DevicePlatform = Schema.Struct({
  os: Schema.Literals(["ios", "android", "macos", "windows", "linux", "web", "other"]),
  osVersion: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
  model: Schema.optional(Schema.String.check(Schema.isMaxLength(128))),
});

export type DevicePlatform = typeof DevicePlatform.Type;

export const Device = Schema.Struct({
  id: UUID,
  name: DeviceName,
  scopes: Schema.Array(CommandScope),
  clientKind: Schema.NullOr(ClientKind),
  platform: Schema.NullOr(DevicePlatform),
  createdAt: Schema.String,
  lastSeenAt: Schema.NullOr(Schema.String),
  lastSeenIp: Schema.NullOr(Schema.String),
  online: Schema.Boolean,
});

export type Device = typeof Device.Type;

export const PairingNetwork = Schema.Literals([
  "overlay-tailscale",
  "overlay-netbird",
  "overlay",
  "loopback-proxy",
  "localhost",
  "other",
]);

export type PairingNetwork = typeof PairingNetwork.Type;

export const pairingTtlSeconds = { default: 300, min: 30, max: 3600 } as const;

export const PairingOffer = Schema.Struct({
  id: UUID,
  deviceName: Schema.NullOr(DeviceName),
  scopes: Schema.Array(CommandScope),
  url: Schema.String,
  network: PairingNetwork,
  createdAt: Schema.String,
  expiresAt: Schema.String,
});

export type PairingOffer = typeof PairingOffer.Type;

export const PairingPreview = Schema.Struct({
  environmentId: Schema.String,
  machine: Machine,
  url: Schema.String,
  network: PairingNetwork,
  scopes: Schema.Array(CommandScope),
  deviceName: Schema.NullOr(DeviceName),
  expiresAt: Schema.String,
});

export type PairingPreview = typeof PairingPreview.Type;

export const PairingChange = Schema.Union([
  Schema.Struct({ status: Schema.Literal("created"), offer: PairingOffer }),
  Schema.Struct({ status: Schema.Literal("consumed"), offer: PairingOffer, device: Device }),
  Schema.Struct({ status: Schema.Literal("expired"), offer: PairingOffer }),
  Schema.Struct({ status: Schema.Literal("cancelled"), offer: PairingOffer }),
  Schema.Struct({ status: Schema.Literal("locked"), offer: PairingOffer }),
]);

export type PairingChange = typeof PairingChange.Type;

export const ListenerCandidate = Schema.Struct({
  host: Schema.String,
  kind: Schema.Literals(["loopback", "overlay"]),
  network: Schema.NullOr(Schema.Literals(["tailscale", "netbird"])),
  interfaceName: Schema.NullOr(Schema.String),
  label: Schema.String,
});

export type ListenerCandidate = typeof ListenerCandidate.Type;

export const ListenerSettings = Schema.Struct({
  host: Schema.String,
  port: Schema.Int,
  publicUrl: Schema.NullOr(Schema.String),
});

export type ListenerSettings = typeof ListenerSettings.Type;

export const RemoteListener = Schema.Struct({
  state: Schema.Literals(["off", "listening", "unreachable"]),
  unreachableSince: Schema.NullOr(Schema.String),
  host: Schema.NullOr(Schema.String),
  port: Schema.NullOr(Schema.Int),
  publicUrl: Schema.NullOr(Schema.String),
  url: Schema.NullOr(Schema.String),
  source: Schema.NullOr(Schema.Literals(["env", "settings"])),
  saved: Schema.NullOr(Schema.Struct({ ...ListenerSettings.fields, enabled: Schema.Boolean })),
  staticToken: Schema.Boolean,
  candidates: Schema.Array(ListenerCandidate),
});

export type RemoteListener = typeof RemoteListener.Type;

const ListenerPort = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(65535),
);

export const RemoteAccessCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("remote-access") }),
  Schema.Struct({ type: Schema.Literal("remote-listener") }),
  Schema.Struct({
    type: Schema.Literal("enable-remote-listener"),
    host: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(255)),
    port: ListenerPort,
    publicUrl: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(2048)))),
  }),
  Schema.Struct({ type: Schema.Literal("disable-remote-listener") }),
  Schema.Struct({
    type: Schema.Literal("start-pairing"),
    scopes: Schema.optional(DeviceScopes),
    deviceName: Schema.optional(Schema.NullOr(DeviceName)),
    ttlSeconds: Schema.optional(Schema.Int),
    url: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(2048)))),
  }),
  Schema.Struct({ type: Schema.Literal("cancel-pairing"), pairingId: UUID }),
  Schema.Struct({ type: Schema.Literal("pairing-preview") }),
  Schema.Struct({
    type: Schema.Literal("pair-device"),
    deviceName: DeviceName,
    scopes: Schema.optional(DeviceScopes),
    platform: Schema.optional(DevicePlatform),
  }),
  Schema.Struct({ type: Schema.Literal("list-devices") }),
  Schema.Struct({ type: Schema.Literal("rename-device"), deviceId: UUID, name: DeviceName }),
  Schema.Struct({ type: Schema.Literal("revoke-device"), deviceId: UUID }),
]);

export type RemoteAccessCommand = typeof RemoteAccessCommand.Type;

export const ErrorCode = Schema.Literals([
  "hello-required",
  "forbidden",
  "rate-limited",
  "scope-not-delegable",
  "invalid-ttl",
  "pairing-unknown",
  "pairing-expired",
  "pairing-used",
  "pairing-cancelled",
  "pairing-locked",
  "revoked",
  "token-refused",
  "device-unknown",
  "listener-disabled",
  "address-not-allowed",
  "unsafe-address",
  "port-in-use",
  "env-override",
  "invalid-url",
  "name-taken",
  "plugin-unavailable",
]);

export type ErrorCode = typeof ErrorCode.Type;

export const ErrorDetails = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("port-in-use"),
    host: Schema.String,
    port: Schema.Int,
    pid: Schema.NullOr(Schema.Int),
    processName: Schema.NullOr(Schema.String),
  }),
]);

export type ErrorDetails = typeof ErrorDetails.Type;

export const Command = Schema.Union([
  HelloCommand,
  SnapshotCommand,
  NavigationCommand,
  RemoteAccessCommand,
  SkillCommand,
  PiExtensionCommand,
  PluginCommand,
  MarketplaceCommand,
  CreateProjectCommand,
  BotCommand,
  AgentLearningCommand,
  McpServerCommand,
  ThreadCommand,
  AgentAccountLoginCommand,
  AgentAccountProvidersCommand,
  Schema.Struct({ type: Schema.Literal("refresh-mission"), missionId: UUID }),
  Schema.Struct({ type: Schema.Literal("mission-pull-requests"), missionId: UUID }),
  Schema.Struct({
    type: Schema.Literal("create-pull-request"),
    missionId: UUID,
    repositoryId: UUID,
    title: Schema.String,
    body: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("update-pull-request"),
    missionId: UUID,
    repositoryId: UUID,
    number: Schema.Int,
    title: Schema.String,
    body: Schema.String,
    base: Schema.NonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("merge-pull-request"),
    missionId: UUID,
    repositoryId: UUID,
    number: Schema.Int,
    headCommit: Schema.NonEmptyString,
    method: PullRequestMergeMethod,
  }),
  Schema.Struct({
    type: Schema.Literal("pull-request-branches"),
    missionId: UUID,
    repositoryId: UUID,
    number: Schema.Int,
  }),
  Schema.Struct({
    type: Schema.Literal("workspace-changes"),
    missionId: UUID,
    repositoryId: UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("workspace-git"),
    missionId: UUID,
    repositoryId: UUID,
    action: WorkspaceGitAction,
  }),
  Schema.Struct({
    type: Schema.Literal("repository-branches"),
    projectId: ProjectId,
    repositoryId: UUID,
    local: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal("workspace-file-diff"),
    missionId: UUID,
    repositoryId: UUID,
    path: Schema.NonEmptyString,
    staged: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("list-workspace-directory"),
    missionId: UUID,
    repositoryId: UUID,
    path: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("read-workspace-file"),
    missionId: UUID,
    repositoryId: UUID,
    path: Schema.NonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("write-workspace-file"),
    missionId: UUID,
    repositoryId: UUID,
    path: Schema.NonEmptyString,
    text: Schema.String.check(Schema.isMaxLength(workspaceTextByteLimit)),
    version: Schema.NullOr(Schema.NonEmptyString),
  }),
  TerminalCommand,
  Schema.Struct({
    type: Schema.Literal("stage-attachment"),
    name: MessageAttachment.fields.name,
    mediaType: MessageAttachment.fields.mediaType,
    data: Schema.String.check(Schema.isMaxLength(Math.ceil((attachmentByteLimit * 4) / 3) + 4)),
  }),
  Schema.Struct({
    type: Schema.Literal("attachment-content"),
    ...RunTarget,
    attachmentId: UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("search-files"),
    projectId: ProjectId,
    missionId: Schema.NullOr(UUID),
    query: Schema.String.check(Schema.isMaxLength(256)),
  }),
  Schema.Struct({ type: Schema.Literal("list-skills"), scope: Schema.optional(SkillListScope) }),
  SpeechCommand,
  RephrasePromptCommand,
  Schema.Struct({ type: Schema.Literal("cancel-rephrase"), rephraseId: UUID }),
  SuggestPromptCommand,
  ImproveDraftCommand,
  Schema.Struct({ type: Schema.Literal("cancel-draft-improvement"), requestId: UUID }),
  GenerateCommitMessageCommand,
  Schema.Struct({ type: Schema.Literal("cancel-commit-message"), requestId: UUID }),
  CookAssistantTurnCommand,
  Schema.Struct({ type: Schema.Literal("cancel-cook-assistant-turn"), requestId: UUID }),
  Schema.Struct({ type: Schema.Literal("tools") }),
  Schema.Struct({ type: Schema.Literal("agent-account-models"), agentAccountId: UUID }),
  Schema.Struct({ type: Schema.Literal("forge-repositories"), query: ForgeQuery }),
  Schema.Struct({ type: Schema.Literal("forge-status"), provider: ForgeProvider }),
  Schema.Struct({
    type: Schema.Literal("activity"),
    projectId: Schema.NullOr(ProjectId),
    botId: Schema.optional(BotId),
  }),
  Schema.Struct({ type: Schema.Literal("spending") }),
  Schema.Struct({ type: Schema.Literal("forge-items"), scope: Schema.optional(ForgeItemScope) }),
  Schema.Struct({
    type: Schema.Literal("search-forge-items"),
    projectId: Schema.NullOr(ProjectId),
    query: Schema.String.check(Schema.isMaxLength(512)),
    kind: Schema.optional(ForgeItemKind),
  }),
  Schema.Struct({ type: Schema.Literal("forge-item"), item: ForgeItemTarget }),
  Schema.Struct({ type: Schema.Literal("forge-item-files"), item: ForgeItemTarget }),
  Schema.Struct({
    type: Schema.Literal("forge-check-log"),
    item: ForgeItemTarget,
    url: Schema.NonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("act-on-forge-item"),
    item: ForgeItemTarget,
    action: ForgeItemAction,
  }),
  Schema.Struct({ type: Schema.Literal("ai-reviews"), item: ForgeItemTarget }),
  Schema.Struct({
    type: Schema.Literal("start-ai-review"),
    item: ForgeItemTarget,
    reviewer: Schema.Union([
      Schema.Struct({ type: Schema.Literal("model"), model: ChosenModel }),
      Schema.Struct({ type: Schema.Literal("agent"), botId: BotId }),
    ]),
    note: Schema.String.check(Schema.isMaxLength(aiReviewNoteLimit)),
    again: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("stop-ai-review"), reviewId: UUID }),
  Schema.Struct({
    type: Schema.Literal("answer-ai-review"),
    reviewId: UUID,
    approvalId: Schema.NonEmptyString,
    decision: Schema.Literals(["allow", "deny"]),
  }),
  Schema.Struct({
    type: Schema.Literal("dismiss-ai-finding"),
    reviewId: UUID,
    findingId: UUID,
    reason: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(aiFindingReasonLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("publish-ai-review"),
    reviewId: UUID,
    findingIds: Schema.Array(UUID).check(Schema.isMinLength(1), Schema.isMaxLength(aiFindingLimit)),
    body: Schema.String.check(Schema.isMaxLength(65536)),
    comments: Schema.Array(ForgeReviewComment).check(Schema.isMaxLength(forgeReviewCommentLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("mark-ai-findings-published"),
    reviewId: UUID,
    findingIds: Schema.Array(UUID).check(Schema.isMinLength(1), Schema.isMaxLength(aiFindingLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("assign-ai-findings"),
    reviewId: UUID,
    findingIds: Schema.Array(UUID).check(Schema.isMinLength(1), Schema.isMaxLength(aiFindingLimit)),
    missionId: MissionId,
  }),
  Schema.Struct({ type: Schema.Literal("reading-guide"), item: ForgeItemTarget }),
  Schema.Struct({
    type: Schema.Literal("write-reading-guide"),
    item: ForgeItemTarget,
    writer: ChosenModel,
    again: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("stop-reading-guide"), item: ForgeItemTarget }),
  Schema.Struct({
    type: Schema.Literal("ask-reading-guide"),
    item: ForgeItemTarget,
    sectionId: UUID,
    question: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(guideQuestionLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("forge-repository-choices"),
    repository: ForgeRepositoryTarget,
  }),
  Schema.Struct({
    type: Schema.Literal("compare-forge-branches"),
    repository: ForgeRepositoryTarget,
    base: Schema.NonEmptyString,
    head: Schema.NonEmptyString,
  }),
  OpenPullRequestCommand,
  WritePullRequestCommand,
  Schema.Struct({ type: Schema.Literal("cancel-pull-request-text"), requestId: UUID }),
]);

export type Command = typeof Command.Type;

export const Request = Schema.Struct({ id: Schema.String, command: Command });

export type CommandRequirement = CommandScope | "pairing";

export const commandScopes: { readonly [Type in Command["type"]]: CommandRequirement } = {
  hello: "read",
  "pairing-preview": "pairing",
  "pair-device": "pairing",
  snapshot: "read",
  thread: "read",
  "agent-account-status": "read",
  "agent-account-models": "read",
  "agent-account-providers": "read",
  "mission-pull-requests": "read",
  "pull-request-branches": "read",
  "workspace-changes": "read",
  "workspace-file-diff": "read",
  "repository-branches": "read",
  "attachment-content": "read",
  "search-files": "read",
  "list-skills": "read",
  "skill-catalog": "read",
  "read-skill": "read",
  "pi-extension-catalog": "read",
  "check-pi-package-updates": "read",
  plugins: "read",
  "call-plugin": "read",
  marketplace: "read",
  "read-marketplace-file": "read",
  tools: "read",
  "forge-status": "read",
  "forge-repositories": "read",
  "forge-items": "read",
  "search-forge-items": "read",
  "forge-item": "read",
  "forge-item-files": "read",
  "forge-check-log": "read",
  "ai-reviews": "read",
  "reading-guide": "read",
  "forge-repository-choices": "read",
  "compare-forge-branches": "read",
  activity: "read",
  spending: "read",
  "list-bots": "read",
  "agent-memory": "read",
  "agent-change": "read",
  "list-mcp-servers": "read",
  "list-workspace-directory": "operate",
  "read-workspace-file": "operate",
  "write-workspace-file": "operate",
  "start-mission": "operate",
  "send-message": "operate",
  "react-to-message": "operate",
  "remove-reaction": "operate",
  "cancel-run": "operate",
  "send-agent-message": "operate",
  "agent-chat": "read",
  "search-messages": "read",
  "rewind-thread": "operate",
  "fork-mission": "operate",
  "respond-approval": "operate",
  "stage-attachment": "operate",
  "refresh-mission": "operate",
  "rename-mission": "operate",
  "set-mission-archived": "operate",
  "hand-off-mission": "operate",
  "set-mission-watch-pull-requests": "operate",
  "restore-archived-missions": "operate",
  "set-mission-read": "operate",
  "set-thread-read": "operate",
  "open-diff": "operate",
  "select-diff-file": "operate",
  "select-project": "operate",
  "select-mission": "operate",
  "create-draft": "operate",
  "update-draft": "operate",
  "delete-draft": "operate",
  "speech-status": "read",
  listen: "operate",
  "prepare-speech": "operate",
  "stop-listening": "operate",
  speak: "operate",
  "start-live-call": "operate",
  "say-in-live-call": "operate",
  "end-live-call": "operate",
  "rephrase-prompt": "operate",
  "cancel-rephrase": "operate",
  "suggest-prompt": "operate",
  "improve-draft": "operate",
  "cancel-draft-improvement": "operate",
  "generate-commit-message": "operate",
  "cancel-commit-message": "operate",
  "cook-assistant-turn": "operate",
  "cancel-cook-assistant-turn": "operate",
  "workspace-git": "git",
  "write-pull-request": "operate",
  "cancel-pull-request-text": "operate",
  "start-ai-review": "operate",
  "stop-ai-review": "operate",
  "answer-ai-review": "operate",
  "dismiss-ai-finding": "operate",
  "publish-ai-review": "git",
  "mark-ai-findings-published": "operate",
  "assign-ai-findings": "operate",
  "write-reading-guide": "operate",
  "stop-reading-guide": "operate",
  "ask-reading-guide": "operate",
  "act-on-forge-item": "git",
  "open-pull-request": "git",
  "create-pull-request": "git",
  "update-pull-request": "git",
  "merge-pull-request": "git",
  "open-terminal": "terminal",
  "attach-terminal": "terminal",
  "terminal-input": "terminal",
  "terminal-resize": "terminal",
  "terminate-terminal": "terminal",
  "create-project": "admin",
  "rename-project": "admin",
  "rename-machine": "admin",
  "attach-repositories": "admin",
  "relocate-repository": "admin",
  "set-repository-base-branch": "admin",
  "set-repository-worktree-setup": "admin",
  "set-project-image": "admin",
  "set-project-archived": "admin",
  "delete-project": "admin",
  "save-credential": "admin",
  "update-credential": "admin",
  "delete-credential": "admin",
  "create-bot": "admin",
  "update-bot": "admin",
  "archive-bot": "admin",
  "delete-bot": "admin",
  "reorder-bots": "admin",
  "set-default-bot": "admin",
  "save-agent-memory": "admin",
  "delete-agent-memory": "admin",
  "undo-agent-change": "admin",
  "save-rule-proposal": "admin",
  "refuse-rule-proposal": "admin",
  "create-mcp-server": "admin",
  "update-mcp-server": "admin",
  "remove-mcp-server": "admin",
  "set-mcp-server-enabled": "admin",
  "check-mcp-server": "admin",
  "sign-in-mcp-server": "admin",
  "cancel-mcp-server-sign-in": "admin",
  "sign-out-mcp-server": "admin",
  "connect-connector": "admin",
  "accept-connector-update": "admin",
  "set-connector-updates": "admin",
  "prune-archived-missions": "admin",
  "delete-mission": "admin",
  "delete-archived-missions": "admin",
  "set-forge-host-enabled": "admin",
  "set-agent-account-models": "admin",
  "set-agent-account-default": "admin",
  "set-agent-account-title-model": "admin",
  "set-agent-account-exploration-model": "admin",
  "set-agent-account-auto-effort-ceiling": "admin",
  "set-agent-account-fallbacks": "admin",
  "set-rephrase-settings": "admin",
  "set-speech-settings": "admin",
  "download-speech-model": "admin",
  "cancel-speech-download": "admin",
  "remove-speech-model": "admin",
  "search-speech-models": "admin",
  "add-speech-model": "admin",
  "speech-server-models": "admin",
  "set-thread-settings": "admin",
  "start-agent-account-login": "admin",
  "answer-agent-account-login-prompt": "admin",
  "cancel-agent-account-login": "admin",
  "sign-out-agent-account-provider": "admin",
  "refresh-provider-usage": "admin",
  "update-provider-account": "admin",
  "order-provider-accounts": "admin",
  "create-skill": "admin",
  "update-skill": "admin",
  "delete-skill": "admin",
  "install-skill": "admin",
  "update-skills": "admin",
  "remove-skill": "admin",
  "set-skill-enabled": "admin",
  "set-pi-extension-enabled": "admin",
  "install-pi-package": "admin",
  "set-plugin-enabled": "admin",
  "set-plugin-order": "admin",
  "plugin-file": "admin",
  "set-plugin-safe-mode": "admin",
  "plugin-updates": "admin",
  "remove-pi-package": "admin",
  "update-pi-packages": "admin",
  "add-skill-folder": "admin",
  "install-marketplace-entry": "admin",
  "update-marketplace-entry": "admin",
  "remove-marketplace-entry": "admin",
  "remote-access": "admin",
  "remote-listener": "admin",
  "enable-remote-listener": "admin",
  "disable-remote-listener": "admin",
  "start-pairing": "admin",
  "cancel-pairing": "admin",
  "list-devices": "admin",
  "rename-device": "admin",
  "revoke-device": "admin",
};

export const allCommandScopes: ReadonlyArray<CommandScope> = CommandScope.literals;

export type Request = typeof Request.Type;

export const RequestField = Schema.Literals([
  "name",
  "source",
  "path",
  "branch",
  "repository",
  "prompt",
  "account",
  "project",
  "title",
  "body",
  "attachment",
  "context",
]);

export type RequestField = typeof RequestField.Type;

export const HelloReply = Schema.Struct({
  id: Schema.String,
  type: Schema.Literal("hello"),
  protocolVersion: Schema.Int,
  daemonVersion: Schema.String,
  environmentId: Schema.String,
  machine: Machine,
  capabilities: Capabilities,
  managed: Schema.Boolean,
  scopes: Schema.Array(CommandScope),
});

export type HelloReply = typeof HelloReply.Type;

export type DaemonEnvironment = Omit<HelloReply, "id" | "type">;

export const Response = Schema.Union([
  HelloReply,
  Schema.Struct({ id: Schema.String, type: Schema.Literal("snapshot"), snapshot: Snapshot }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("project-created"),
    snapshot: Snapshot,
    projectId: ProjectId,
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("bot"), bot: Bot }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("bots"), bots: Schema.Array(Bot) }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("mcp-servers"),
    mcpServers: Schema.Array(McpServer),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("draft-created"),
    snapshot: Snapshot,
    draftId: DraftId,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("mission-started"),
    snapshot: Snapshot,
    missionId: UUID,
    threadId: ThreadId,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("thread-ack"),
    delivery: Schema.optional(MessageDelivery),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-message-sent"),
    botId: BotId,
    threadId: ThreadId,
    delivery: MessageDelivery,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-chat-state"),
    botId: BotId,
    threadId: Schema.NullOr(ThreadId),
    events: Schema.Array(ThreadEvent),
    cursor: Schema.Int,
    watermark: Schema.Int,
    more: Schema.Boolean,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("message-matches"),
    messages: Schema.Array(MessageMatch),
    indexing: Schema.Boolean,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-status"),
    status: AgentAccountStatus,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-login"),
    login: AgentAccountLogin,
  }),
  Schema.Struct({ type: Schema.Literal("agent-account-login-changed"), login: AgentAccountLogin }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("ai-reviews"),
    reviews: Schema.Array(AiReview),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("ai-review"), review: AiReview }),
  Schema.Struct({ type: Schema.Literal("ai-review-changed"), review: AiReview }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("reading-guide"),
    guide: Schema.NullOr(ReadingGuide),
  }),
  Schema.Struct({ type: Schema.Literal("reading-guide-changed"), guide: ReadingGuide }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-providers"),
    providers: AgentAccountProviders,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("thread-state"),
    mission: Mission,
    threadId: ThreadId,
    events: Schema.Array(ThreadEvent),
    cursor: Schema.Int,
    watermark: Schema.Int,
  }),
  Schema.Struct({
    type: Schema.Literal("thread-event"),
    threadId: ThreadId,
    event: ThreadEvent,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("tools"),
    tools: Schema.Array(LocalTool),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-models"),
    models: AgentAccountModels,
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("forge-repositories"), page: ForgePage }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("forge-status"), status: ForgeStatus }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("mission-pull-requests"),
    missionId: UUID,
    pullRequests: Schema.Array(WorkspacePullRequest),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pull-request-created"),
    repositoryId: UUID,
    pullRequest: PullRequest,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pull-request-updated"),
    repositoryId: UUID,
    pullRequest: PullRequest,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pull-request-branches"),
    branches: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("workspace-changes"),
    changes: WorkspaceChanges,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("activity"),
    days: Schema.Array(ActivityDay),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("spending"), spending: Spending }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("forge-items"), forgeItems: ForgeItems }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("forge-item"), item: ForgeItemDetail }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("forge-item-files"),
    files: Schema.Array(ForgeItemFile),
    truncated: Schema.Boolean,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("forge-check-log"),
    log: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("forge-repository-choices"),
    choices: ForgeRepositoryChoices,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("forge-comparison"),
    comparison: ForgeComparison,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pull-request-opened"),
    item: ForgeItemTarget,
    problems: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pull-request-text"),
    title: Schema.String,
    body: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("repository-branches"),
    repositoryId: UUID,
    current: Schema.NullOr(Schema.String),
    defaultBranch: Schema.NullOr(Schema.String),
    branches: Schema.Array(Schema.String),
    checkedOut: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("workspace-file-diff"),
    diff: WorkspaceFileDiff,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("workspace-directory"),
    entries: Schema.Array(WorkspaceDirectoryEntry),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("workspace-file"),
    file: WorkspaceFile,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("workspace-file-written"),
    result: WorkspaceFileSave,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("attachment-staged"),
    attachment: MessageAttachment,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("attachment-content"),
    attachment: MessageAttachment,
    data: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("files"),
    files: Schema.Array(WorkspaceEntry).check(Schema.isMaxLength(50)),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("skills"),
    skills: Schema.Array(Skill),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-memory"),
    botId: BotId,
    files: Schema.Array(AgentMemoryFile),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-change"),
    change: AgentChange,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("skill-catalog"),
    catalog: SkillCatalog,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("skill-document"),
    document: SkillDocument,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pi-extension-catalog"),
    catalog: PiExtensionCatalog,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("plugins"),
    plugins: Schema.Array(InstalledPlugin),
    daemonSafeMode: Schema.optional(Schema.NullOr(DaemonSafeMode)),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("plugin-result"),
    output: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("plugin-updates"),
    updates: Schema.Array(PluginUpdate),
  }),
  Schema.Struct({ type: Schema.Literal("plugins-changed") }),
  Schema.Struct({
    type: Schema.Literal("plugin-event"),
    plugin: Schema.String,
    event: Schema.String,
    data: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("plugin-file"),
    mediaType: Schema.String,
    content: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("marketplace"),
    catalog: MarketplaceCatalog,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("marketplace-file"),
    path: Schema.String,
    content: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("prompt-rephrased"),
    prompt: Schema.String,
    mentions: Schema.Array(RephrasedMention),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("rephrase-cancelled") }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("speech-status"), status: SpeechStatus }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("speech-models-found"),
    models: Schema.Array(FoundSpeechModel),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("speech-server-models"),
    models: Schema.Array(Schema.String),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("heard"), heard: Heard }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("spoken"), audio: Schema.String }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("live-call-started"),
    answer: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("prompt-suggested"),
    prompt: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("draft-improvement-cancelled") }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("commit-message-generated"),
    message: Schema.String.check(Schema.isMaxLength(65_536)),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("commit-message-cancelled") }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("cook-assistant-replied"),
    turn: CookAssistantTurn,
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("cook-assistant-turn-cancelled") }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("error"),
    message: Schema.String,
    field: Schema.optional(RequestField),
    sourceIndex: Schema.optional(Schema.Int),
    code: Schema.optional(ErrorCode),
    details: Schema.optional(ErrorDetails),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("terminal-opened"),
    session: TerminalSession,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("terminal-replay"),
    replay: TerminalReplay,
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("terminal-ack") }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("ack") }),
  Schema.Struct({ type: Schema.Literal("terminal-event"), event: TerminalEvent }),
  Schema.Struct({ type: Schema.Literal("snapshot-changed"), snapshot: Snapshot }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("remote-access"),
    listener: RemoteListener,
    offers: Schema.Array(PairingOffer),
    devices: Schema.Array(Device),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("remote-listener"),
    listener: RemoteListener,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pairing-started"),
    offer: PairingOffer,
    secret: Schema.String,
    shortCode: Schema.String,
    link: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pairing-preview"),
    preview: PairingPreview,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pairing-offers"),
    offers: Schema.Array(PairingOffer),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("device-paired"),
    device: Device,
    token: Schema.String,
    environmentId: Schema.String,
    machine: Machine,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("devices"),
    devices: Schema.Array(Device),
  }),
  Schema.Struct({ type: Schema.Literal("pairing-changed"), change: PairingChange }),
  Schema.Struct({ type: Schema.Literal("devices-changed"), devices: Schema.Array(Device) }),
  Schema.Struct({ type: Schema.Literal("remote-listener-changed"), listener: RemoteListener }),
]);

export type Response = typeof Response.Type;

export type Reply = Exclude<
  Response,
  {
    type:
      | "snapshot-changed"
      | "terminal-event"
      | "thread-event"
      | "agent-account-login-changed"
      | "ai-review-changed"
      | "reading-guide-changed"
      | "pairing-changed"
      | "devices-changed"
      | "remote-listener-changed"
      | "plugin-event"
      | "plugins-changed";
  }
>;

export type Push = Exclude<Response, Reply>;

export const pushScopes: { readonly [Type in Push["type"]]: CommandScope } = {
  "snapshot-changed": "read",
  "thread-event": "read",
  "terminal-event": "terminal",
  "agent-account-login-changed": "admin",
  "ai-review-changed": "read",
  "reading-guide-changed": "read",
  "pairing-changed": "admin",
  "devices-changed": "admin",
  "remote-listener-changed": "admin",
  "plugin-event": "admin",
  "plugins-changed": "admin",
};

export function isPush(response: Response): response is Push {
  return Object.hasOwn(pushScopes, response.type);
}

export const decodeRequest = Schema.decodeUnknownSync(Request);
export const decodeResponse = Schema.decodeUnknownSync(Response);
export const decodeCommand = Schema.decodeUnknownSync(Command);

export const decodeHelloVersion = Schema.decodeUnknownOption(
  Schema.Struct({ id: Schema.String, type: Schema.Literal("hello"), protocolVersion: Schema.Int }),
);

export const pairingSecretPrefix = "cps_";
export const deviceTokenPrefix = "cdt_";
export const shortCodeAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const shortCodeAliases: Readonly<Record<string, string>> = { I: "1", L: "1", O: "0" };

export function normalizeShortCode(value: string): string | null {
  const compact = value
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[ILO]/g, (letter) => shortCodeAliases[letter] ?? letter);

  if (compact.length !== 8 || [...compact].some((char) => !shortCodeAlphabet.includes(char)))
    return null;

  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}

export const defaultOverlayDomains: readonly string[] = ["ts.net", "netbird.cloud"];

function matchesDomain(host: string, domain: string): boolean {
  const suffix = domain
    .trim()
    .toLowerCase()
    .replace(/^\*?\./, "");

  return suffix !== "" && (host === suffix || host.endsWith(`.${suffix}`));
}

export function isPrivateIpv4(host: string): boolean {
  return /^(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function isPrivateOverlayHost(
  hostname: string,
  overlayDomains: readonly string[] = [],
): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");

  return (
    host === "localhost" ||
    host === "::1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(host) ||
    [...defaultOverlayDomains, ...overlayDomains].some((domain) => matchesDomain(host, domain))
  );
}

export const compatibleProtocol = (version: number): boolean => version === protocolVersion;
