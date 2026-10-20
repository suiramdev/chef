import {
  ActivityDay,
  Spending,
  attachmentByteLimit,
  attachmentCountLimit,
  WorkspaceEntry,
  MessageAttachment,
  MessageContext,
  Skill,
  SkillCatalog,
  SkillContent,
  SkillDescription,
  SkillDocument,
  SkillName,
  SkillsSource,
  SkillTarget,
  ConversationEvent,
  AgentAccount,
  AgentAccountLogin,
  AgentAccountStatus,
  AgentAccountUsage,
  EffortLevel,
  ApprovalMode,
  ForgeHost,
  ForgeHostname,
  ForgeItems,
  ForgeProvider,
  ForgeRepository,
  ForgeStatus,
  HarnessId,
  AgentAccountModels,
  AgentAccountSettings,
  ModelId,
  LocalTool,
  Machine,
  Project,
  ProjectId,
  ProjectImage,
  ProjectName,
  DiffSession,
  Draft,
  DraftId,
  Session,
  TerminalEvent,
  TerminalSession,
  Thread,
  ThreadActivity,
  ThreadId,
  ThreadLayout,
  PullRequest,
  PullRequestMergeMethod,
  RephraseSettings,
  WorkspacePullRequest,
  WorkspaceChanges,
  WorkspaceFileDiff,
  WorkspaceGitAction,
} from "@chef/domain";
import { Schema } from "effect";

export const Snapshot = Schema.Struct({
  machine: Machine,
  projects: Schema.Array(Project),
  agentAccounts: Schema.Array(AgentAccount),
  threads: Schema.Array(Thread),
  sessions: Schema.Array(Session),
  drafts: Schema.Array(Draft),
  activity: Schema.Array(ThreadActivity),
  lastProjectId: Schema.NullOr(ProjectId),
  lastThreadId: Schema.NullOr(ThreadId),
  projectsDirectory: Schema.String,
  disabledForgeHosts: Schema.Array(ForgeHost),
  agentAccountSettings: Schema.Array(AgentAccountSettings),
  rephraseSettings: RephraseSettings,
});

export type Snapshot = typeof Snapshot.Type;

export const RepositorySource = Schema.Union(
  Schema.Struct({ type: Schema.Literal("local"), path: Schema.NonEmptyString }),
  Schema.Struct({
    type: Schema.Literal("clone"),
    provider: Schema.Union(Schema.Literal("git"), ForgeProvider),
    url: Schema.NonEmptyString,
  }),
);

export type RepositorySource = typeof RepositorySource.Type;

const RepositorySources = Schema.Array(RepositorySource).pipe(Schema.maxItems(20));

export const SnapshotCommand = Schema.Union(
  Schema.Struct({ type: Schema.Literal("snapshot") }),
  Schema.Struct({
    type: Schema.Literal("create-agent-account"),
    harnessId: AgentAccount.fields.harnessId,
    name: AgentAccount.fields.name,
  }),
  Schema.Struct({
    type: Schema.Literal("rename-agent-account"),
    agentAccountId: Schema.UUID,
    name: AgentAccount.fields.name,
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-enabled"),
    agentAccountId: Schema.UUID,
    enabled: AgentAccount.fields.enabled,
  }),
  Schema.Struct({
    type: Schema.Literal("remove-agent-account"),
    agentAccountId: Schema.UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("rename-project"),
    projectId: ProjectId,
    name: ProjectName,
  }),
  Schema.Struct({
    type: Schema.Literal("attach-repositories"),
    projectId: ProjectId,
    sources: RepositorySources.pipe(Schema.minItems(1)),
  }),
  Schema.Struct({
    type: Schema.Literal("relocate-repository"),
    projectId: ProjectId,
    repositoryId: Schema.UUID,
    path: Schema.NonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("set-repository-base-branch"),
    projectId: ProjectId,
    repositoryId: Schema.UUID,
    branch: Schema.NullOr(Schema.NonEmptyString),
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
  Schema.Struct({ type: Schema.Literal("select-project"), projectId: Schema.NullOr(ProjectId) }),
  Schema.Struct({ type: Schema.Literal("select-thread"), threadId: ThreadId }),
  Schema.Struct({
    type: Schema.Literal("rename-thread"),
    threadId: ThreadId,
    name: Thread.fields.name,
  }),
  Schema.Struct({
    type: Schema.Literal("set-thread-archived"),
    threadId: ThreadId,
    archived: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("prune-archived-threads"),
    olderThanHours: Schema.NonNegative,
  }),
  Schema.Struct({
    type: Schema.Literal("set-thread-read"),
    threadId: ThreadId,
    read: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("set-thread-layout"),
    threadId: ThreadId,
    layout: ThreadLayout,
  }),
  Schema.Struct({
    type: Schema.Literal("open-diff"),
    threadId: ThreadId,
    repositoryId: Schema.UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("select-diff-file"),
    sessionId: Schema.UUID,
    file: DiffSession.fields.file,
  }),
  Schema.Struct({
    type: Schema.Literal("set-forge-host-enabled"),
    host: ForgeHost,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-runtime"),
    agentAccountId: Schema.UUID,
    binaryPath: AgentAccountSettings.fields.binaryPath,
    launchArguments: AgentAccountSettings.fields.launchArguments,
    autoCompactWindow: AgentAccountSettings.fields.autoCompactWindow,
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-models"),
    agentAccountId: Schema.UUID,
    models: AgentAccountSettings.fields.models,
  }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-default"),
    agentAccountId: Schema.UUID,
    model: AgentAccountSettings.fields.defaultModel,
    effort: AgentAccountSettings.fields.defaultEffort,
  }),
  Schema.Struct({ type: Schema.Literal("set-rephrase-settings"), settings: RephraseSettings }),
  Schema.Struct({
    type: Schema.Literal("create-draft"),
    projectId: ProjectId,
    ...Draft.pick("title", "body").fields,
  }),
  Schema.Struct({
    type: Schema.Literal("update-draft"),
    draftId: DraftId,
    ...Draft.pick("title", "body").fields,
  }),
  Schema.Struct({ type: Schema.Literal("delete-draft"), draftId: DraftId }),
  Schema.Struct({
    type: Schema.Literal("set-agent-account-title-model"),
    agentAccountId: Schema.UUID,
    model: AgentAccountSettings.fields.titleModel,
  }),
);

export type SnapshotCommand = typeof SnapshotCommand.Type;

export const CreateProjectCommand = Schema.Struct({
  type: Schema.Literal("create-project"),
  name: ProjectName,
  sources: RepositorySources,
});

export type CreateProjectCommand = typeof CreateProjectCommand.Type;

const ConversationPrompt = Schema.String.pipe(Schema.pattern(/\S/), Schema.maxLength(16384));

export const PromptContext = Schema.Struct({
  mentions: MessageContext.fields.mentions,
  attachmentIds: Schema.Array(Schema.UUID).pipe(Schema.maxItems(attachmentCountLimit)),
});

export type PromptContext = typeof PromptContext.Type;

export const requestPayloadLimit = Math.ceil((attachmentByteLimit * 4) / 3) + 64 * 1024;

export const StartConversationCommand = Schema.Struct({
  type: Schema.Literal("start-conversation"),
  projectId: ProjectId,
  agentAccountId: Schema.UUID,
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  fastMode: Schema.Boolean,
  approvalMode: ApprovalMode,
  planMode: Schema.optional(Schema.Boolean),
  mode: Schema.Literal("worktree", "checkout"),
  prompt: ConversationPrompt,
  context: PromptContext,
  draftId: Schema.optional(DraftId),
  baseBranches: Schema.optional(
    Schema.Array(Schema.Struct({ repositoryId: Schema.UUID, branch: Schema.NonEmptyString })),
  ),
});

export type StartConversationCommand = typeof StartConversationCommand.Type;

export const SendMessageCommand = Schema.Struct({
  type: Schema.Literal("send-message"),
  threadId: Schema.UUID,
  prompt: ConversationPrompt,
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  fastMode: Schema.Boolean,
  approvalMode: ApprovalMode,
  planMode: Schema.optional(Schema.Boolean),
  context: PromptContext,
});

export type SendMessageCommand = typeof SendMessageCommand.Type;

export const ConversationCommand = Schema.Union(
  StartConversationCommand,
  SendMessageCommand,
  Schema.Struct({
    type: Schema.Literal("conversation"),
    threadId: Schema.UUID,
    after: Schema.optional(Schema.Int.pipe(Schema.greaterThanOrEqualTo(0))),
  }),
  Schema.Struct({ type: Schema.Literal("cancel-run"), threadId: Schema.UUID }),
  Schema.Struct({
    type: Schema.Literal("respond-approval"),
    threadId: Schema.UUID,
    approvalId: Schema.String,
    decision: Schema.Literal("allow", "deny"),
    answers: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.String })),
    scope: Schema.optional(Schema.Literal("once", "always")),
  }),
  Schema.Struct({ type: Schema.Literal("agent-account-status"), agentAccountId: Schema.UUID }),
  Schema.Struct({ type: Schema.Literal("agent-account-usage"), agentAccountId: Schema.UUID }),
);

export type ConversationCommand = typeof ConversationCommand.Type;

export const RephrasePromptCommand = Schema.Struct({
  type: Schema.Literal("rephrase-prompt"),
  rephraseId: Schema.UUID,
  agentAccountId: Schema.UUID,
  prompt: ConversationPrompt,
  context: PromptContext,
});

export type RephrasePromptCommand = typeof RephrasePromptCommand.Type;

export const ImproveDraftCommand = Schema.Struct({
  type: Schema.Literal("improve-draft"),
  requestId: Schema.UUID,
  projectId: ProjectId,
  agentAccountId: Schema.UUID,
  body: Draft.fields.body,
  selection: Schema.NullOr(Draft.fields.body),
  instruction: Schema.String.pipe(Schema.pattern(/\S/), Schema.maxLength(2000)),
});

export type ImproveDraftCommand = typeof ImproveDraftCommand.Type;

export const GenerateCommitMessageCommand = Schema.Struct({
  type: Schema.Literal("generate-commit-message"),
  requestId: Schema.UUID,
  threadId: Schema.UUID,
  repositoryId: Schema.UUID,
  draft: Schema.String.pipe(Schema.maxLength(65_536)),
});

export type GenerateCommitMessageCommand = typeof GenerateCommitMessageCommand.Type;

export const RephrasedMention = Schema.Struct({
  start: Schema.Int.pipe(Schema.greaterThanOrEqualTo(0)),
  end: Schema.Int.pipe(Schema.greaterThan(0)),
  source: Schema.Int.pipe(Schema.greaterThanOrEqualTo(0)),
});

export type RephrasedMention = typeof RephrasedMention.Type;

export const AgentAccountLoginCode = Schema.String.pipe(
  Schema.pattern(/^[^\r\n]*\S[^\r\n]*$/),
  Schema.maxLength(4096),
);

export const AgentAccountLoginCommand = Schema.Union(
  Schema.Struct({ type: Schema.Literal("start-agent-account-login"), agentAccountId: Schema.UUID }),
  Schema.Struct({
    type: Schema.Literal("start-new-agent-account-login"),
    harnessId: AgentAccount.fields.harnessId,
    name: AgentAccount.fields.name,
  }),
  Schema.Struct({
    type: Schema.Literal("submit-agent-account-login-code"),
    agentAccountId: Schema.UUID,
    code: AgentAccountLoginCode,
  }),
  Schema.Struct({
    type: Schema.Literal("cancel-agent-account-login"),
    agentAccountId: Schema.UUID,
  }),
);

export type AgentAccountLoginCommand = typeof AgentAccountLoginCommand.Type;

export const ForgeQuery = Schema.Struct({
  provider: ForgeProvider,
  hostname: ForgeHostname,
  page: Schema.Int.pipe(Schema.greaterThanOrEqualTo(1)),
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

const TerminalCursor = Schema.Int.pipe(Schema.greaterThanOrEqualTo(0));

const TerminalSize = {
  cols: Schema.Int.pipe(Schema.between(2, 500)),
  rows: Schema.Int.pipe(Schema.between(1, 300)),
};

export const TerminalCommand = Schema.Union(
  Schema.Struct({
    type: Schema.Literal("open-terminal"),
    threadId: Schema.UUID,
    repositoryId: Schema.optional(Schema.UUID),
    ...TerminalSize,
  }),
  Schema.Struct({
    type: Schema.Literal("attach-terminal"),
    sessionId: Schema.UUID,
    after: TerminalCursor,
    through: Schema.optional(TerminalCursor),
  }),
  Schema.Struct({
    type: Schema.Literal("terminal-input"),
    sessionId: Schema.UUID,
    data: Schema.String.pipe(Schema.maxLength(terminalInputLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("terminal-resize"),
    sessionId: Schema.UUID,
    ...TerminalSize,
  }),
  Schema.Struct({ type: Schema.Literal("terminate-terminal"), sessionId: Schema.UUID }),
);

export type TerminalCommand = typeof TerminalCommand.Type;

export const TerminalReplay = Schema.Struct({
  session: TerminalSession,
  events: Schema.Array(TerminalEvent),
  cursor: TerminalCursor,
  watermark: TerminalCursor,
});

export type TerminalReplay = typeof TerminalReplay.Type;

const SkillRequest = { agentAccountId: Schema.UUID, target: SkillTarget };

export const SkillCommand = Schema.Union(
  Schema.Struct({ type: Schema.Literal("skill-catalog"), agentAccountId: Schema.UUID }),
  Schema.Struct({ type: Schema.Literal("read-skill"), ...SkillRequest, name: SkillName }),
  Schema.Struct({
    type: Schema.Literal("create-skill"),
    ...SkillRequest,
    name: SkillName,
    description: SkillDescription,
    content: SkillContent,
  }),
  Schema.Struct({
    type: Schema.Literal("update-skill"),
    ...SkillRequest,
    name: SkillName,
    description: SkillDescription,
    content: SkillContent,
  }),
  Schema.Struct({ type: Schema.Literal("delete-skill"), ...SkillRequest, name: SkillName }),
  Schema.Struct({ type: Schema.Literal("install-skill"), ...SkillRequest, source: SkillsSource }),
  Schema.Struct({
    type: Schema.Literal("update-skills"),
    ...SkillRequest,
    names: Schema.Array(SkillName).pipe(Schema.maxItems(200)),
  }),
  Schema.Struct({ type: Schema.Literal("remove-skill"), ...SkillRequest, name: SkillName }),
);

export type SkillCommand = typeof SkillCommand.Type;

export const Command = Schema.Union(
  SnapshotCommand,
  SkillCommand,
  CreateProjectCommand,
  ConversationCommand,
  AgentAccountLoginCommand,
  Schema.Struct({ type: Schema.Literal("refresh-thread"), threadId: Schema.UUID }),
  Schema.Struct({ type: Schema.Literal("thread-pull-requests"), threadId: Schema.UUID }),
  Schema.Struct({
    type: Schema.Literal("create-pull-request"),
    threadId: Schema.UUID,
    repositoryId: Schema.UUID,
    title: Schema.String,
    body: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("update-pull-request"),
    threadId: Schema.UUID,
    repositoryId: Schema.UUID,
    number: Schema.Int,
    title: Schema.String,
    body: Schema.String,
    base: Schema.NonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("merge-pull-request"),
    threadId: Schema.UUID,
    repositoryId: Schema.UUID,
    number: Schema.Int,
    headCommit: Schema.NonEmptyString,
    method: PullRequestMergeMethod,
  }),
  Schema.Struct({
    type: Schema.Literal("pull-request-branches"),
    threadId: Schema.UUID,
    repositoryId: Schema.UUID,
    number: Schema.Int,
  }),
  Schema.Struct({
    type: Schema.Literal("workspace-changes"),
    threadId: Schema.UUID,
    repositoryId: Schema.UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("workspace-git"),
    threadId: Schema.UUID,
    repositoryId: Schema.UUID,
    action: WorkspaceGitAction,
  }),
  Schema.Struct({
    type: Schema.Literal("repository-branches"),
    projectId: ProjectId,
    repositoryId: Schema.UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("workspace-file-diff"),
    threadId: Schema.UUID,
    repositoryId: Schema.UUID,
    path: Schema.NonEmptyString,
    staged: Schema.Boolean,
  }),
  TerminalCommand,
  Schema.Struct({
    type: Schema.Literal("stage-attachment"),
    name: MessageAttachment.fields.name,
    mediaType: MessageAttachment.fields.mediaType,
    data: Schema.String.pipe(Schema.maxLength(Math.ceil((attachmentByteLimit * 4) / 3) + 4)),
  }),
  Schema.Struct({
    type: Schema.Literal("attachment-content"),
    threadId: Schema.UUID,
    attachmentId: Schema.UUID,
  }),
  Schema.Struct({
    type: Schema.Literal("search-files"),
    projectId: ProjectId,
    threadId: Schema.NullOr(Schema.UUID),
    query: Schema.String.pipe(Schema.maxLength(256)),
  }),
  Schema.Struct({
    type: Schema.Literal("list-skills"),
    projectId: ProjectId,
    threadId: Schema.NullOr(Schema.UUID),
    agentAccountId: Schema.UUID,
  }),
  RephrasePromptCommand,
  Schema.Struct({ type: Schema.Literal("cancel-rephrase"), rephraseId: Schema.UUID }),
  ImproveDraftCommand,
  Schema.Struct({ type: Schema.Literal("cancel-draft-improvement"), requestId: Schema.UUID }),
  GenerateCommitMessageCommand,
  Schema.Struct({ type: Schema.Literal("cancel-commit-message"), requestId: Schema.UUID }),
  Schema.Struct({ type: Schema.Literal("tools") }),
  Schema.Struct({ type: Schema.Literal("update-harness"), harness: HarnessId }),
  Schema.Struct({ type: Schema.Literal("agent-account-models"), agentAccountId: Schema.UUID }),
  Schema.Struct({ type: Schema.Literal("forge-repositories"), query: ForgeQuery }),
  Schema.Struct({ type: Schema.Literal("forge-status"), provider: ForgeProvider }),
  Schema.Struct({ type: Schema.Literal("activity"), projectId: Schema.NullOr(ProjectId) }),
  Schema.Struct({ type: Schema.Literal("spending") }),
  Schema.Struct({ type: Schema.Literal("forge-items") }),
);

export type Command = typeof Command.Type;

export const Request = Schema.Struct({ id: Schema.String, command: Command });

export type Request = typeof Request.Type;

export const RequestField = Schema.Literal(
  "name",
  "source",
  "branch",
  "repository",
  "prompt",
  "account",
  "project",
  "title",
  "body",
  "attachment",
  "context",
);

export type RequestField = typeof RequestField.Type;

export const Response = Schema.Union(
  Schema.Struct({ id: Schema.String, type: Schema.Literal("snapshot"), snapshot: Snapshot }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-created"),
    agentAccountId: Schema.UUID,
    snapshot: Snapshot,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("project-created"),
    snapshot: Snapshot,
    projectId: ProjectId,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("draft-created"),
    snapshot: Snapshot,
    draftId: DraftId,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("conversation-started"),
    snapshot: Snapshot,
    threadId: Schema.UUID,
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("conversation-ack") }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-status"),
    status: AgentAccountStatus,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-usage"),
    usage: AgentAccountUsage,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("agent-account-login"),
    login: AgentAccountLogin,
  }),
  Schema.Struct({ type: Schema.Literal("agent-account-login-changed"), login: AgentAccountLogin }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("conversation-state"),
    thread: Thread,
    events: Schema.Array(ConversationEvent),
    cursor: Schema.Int,
    watermark: Schema.Int,
  }),
  Schema.Struct({ type: Schema.Literal("conversation-event"), event: ConversationEvent }),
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
    type: Schema.Literal("thread-pull-requests"),
    threadId: Schema.UUID,
    pullRequests: Schema.Array(WorkspacePullRequest),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pull-request-created"),
    repositoryId: Schema.UUID,
    pullRequest: PullRequest,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("pull-request-updated"),
    repositoryId: Schema.UUID,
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
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("repository-branches"),
    repositoryId: Schema.UUID,
    current: Schema.NullOr(Schema.String),
    defaultBranch: Schema.NullOr(Schema.String),
    branches: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("workspace-file-diff"),
    diff: WorkspaceFileDiff,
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
    files: Schema.Array(WorkspaceEntry).pipe(Schema.maxItems(50)),
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("skills"),
    skills: Schema.Array(Skill),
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
    type: Schema.Literal("prompt-rephrased"),
    prompt: Schema.String,
    mentions: Schema.Array(RephrasedMention),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("rephrase-cancelled") }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("draft-improved"),
    markdown: Draft.fields.body,
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("draft-improvement-cancelled") }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("commit-message-generated"),
    message: Schema.String.pipe(Schema.maxLength(65_536)),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("commit-message-cancelled") }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("error"),
    message: Schema.String,
    field: Schema.optional(RequestField),
    sourceIndex: Schema.optional(Schema.Int),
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
  Schema.Struct({ type: Schema.Literal("terminal-event"), event: TerminalEvent }),
  Schema.Struct({ type: Schema.Literal("snapshot-changed"), snapshot: Snapshot }),
);

export type Response = typeof Response.Type;

export type Reply = Exclude<
  Response,
  {
    type:
      | "snapshot-changed"
      | "terminal-event"
      | "conversation-event"
      | "agent-account-login-changed";
  }
>;

export const decodeRequest = Schema.decodeUnknownSync(Request);
export const decodeResponse = Schema.decodeUnknownSync(Response);
export const decodeCommand = Schema.decodeUnknownSync(Command);
