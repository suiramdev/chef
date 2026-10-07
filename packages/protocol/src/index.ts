import {
  ConversationEvent,
  AgentAccount,
  AgentAccountStatus,
  ForgeHost,
  ForgeHostname,
  ForgeProvider,
  ForgeRepository,
  ForgeStatus,
  LocalTool,
  Machine,
  Project,
  ProjectId,
  ProjectName,
  DiffSession,
  Session,
  TerminalEvent,
  TerminalSession,
  Thread,
  ThreadId,
  ThreadLayout,
  PullRequest,
  WorkspacePullRequest,
  WorkspaceChanges,
  WorkspaceFileDiff,
} from "@chef/domain";
import { Schema } from "effect";

export const Snapshot = Schema.Struct({
  machine: Machine,
  projects: Schema.Array(Project),
  agentAccounts: Schema.Array(AgentAccount),
  threads: Schema.Array(Thread),
  sessions: Schema.Array(Session),
  /** The last destination: its Thread when one was opened last, else the Project, else none. */
  lastProjectId: Schema.NullOr(ProjectId),
  lastThreadId: Schema.NullOr(ThreadId),
  /** Where Chef clones Repositories, abbreviated with `~` for display. */
  projectsDirectory: Schema.String,
  /** Signed-in hosts the user turned off; every other sign-in is browsed. */
  disabledForgeHosts: Schema.Array(ForgeHost),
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
  Schema.Struct({ type: Schema.Literal("select-project"), projectId: Schema.NullOr(ProjectId) }),
  Schema.Struct({ type: Schema.Literal("select-thread"), threadId: ThreadId }),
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
);

export type SnapshotCommand = typeof SnapshotCommand.Type;

export const CreateProjectCommand = Schema.Struct({
  type: Schema.Literal("create-project"),
  name: ProjectName,
  sources: RepositorySources,
});

export type CreateProjectCommand = typeof CreateProjectCommand.Type;

const ConversationPrompt = Schema.String.pipe(Schema.pattern(/\S/), Schema.maxLength(16384));
const RepositoryIds = Schema.Array(Schema.UUID).pipe(Schema.maxItems(20));

export const StartConversationCommand = Schema.Struct({
  type: Schema.Literal("start-conversation"),
  projectId: ProjectId,
  agentAccountId: Schema.UUID,
  mode: Schema.Literal("worktree", "checkout"),
  prompt: ConversationPrompt,
  repositoryIds: RepositoryIds,
});

export type StartConversationCommand = typeof StartConversationCommand.Type;

export const SendMessageCommand = Schema.Struct({
  type: Schema.Literal("send-message"),
  threadId: Schema.UUID,
  prompt: ConversationPrompt,
  repositoryIds: RepositoryIds,
});

export type SendMessageCommand = typeof SendMessageCommand.Type;

const ApprovalAnswers = Schema.declare(
  Schema.is(Schema.Record({ key: Schema.String, value: Schema.String })),
);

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
    answers: Schema.optional(ApprovalAnswers),
  }),
  Schema.Struct({ type: Schema.Literal("agent-account-status"), agentAccountId: Schema.UUID }),
);

export type ConversationCommand = typeof ConversationCommand.Type;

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

// JSON can encode one UTF-16 code unit as six bytes; leave room for the 64 KiB envelope.
export const terminalInputLimit = 8192;

/** A pull request description, bounded like terminal input so the request fits the envelope. */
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

export const Command = Schema.Union(
  SnapshotCommand,
  CreateProjectCommand,
  ConversationCommand,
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
    type: Schema.Literal("workspace-changes"),
    threadId: Schema.UUID,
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
  Schema.Struct({ type: Schema.Literal("tools") }),
  Schema.Struct({ type: Schema.Literal("forge-repositories"), query: ForgeQuery }),
  Schema.Struct({ type: Schema.Literal("forge-status"), provider: ForgeProvider }),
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
    type: Schema.Literal("workspace-changes"),
    changes: WorkspaceChanges,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("workspace-file-diff"),
    diff: WorkspaceFileDiff,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("error"),
    message: Schema.String,
    field: Schema.optional(RequestField),
    /** Index of the failing entry in the command's `sources`. */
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
  { type: "snapshot-changed" | "terminal-event" | "conversation-event" }
>;

export const decodeRequest = Schema.decodeUnknownSync(Request);
export const decodeResponse = Schema.decodeUnknownSync(Response);
export const decodeCommand = Schema.decodeUnknownSync(Command);
