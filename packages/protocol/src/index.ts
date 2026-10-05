import {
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
  Session,
  TerminalEvent,
  Thread,
} from "@chef/domain";
import { Schema } from "effect";

export const Snapshot = Schema.Struct({
  machine: Machine,
  projects: Schema.Array(Project),
  threads: Schema.Array(Thread),
  sessions: Schema.Array(Session),
  lastProjectId: Schema.NullOr(ProjectId),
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

const ThreadCreationFields = {
  type: Schema.Literal("create-thread"),
  projectId: ProjectId,
  repositoryId: Schema.UUID,
  name: Schema.String,
};

export const CreateThreadCommand = Schema.Union(
  Schema.Struct({
    ...ThreadCreationFields,
    mode: Schema.Literal("worktree"),
    branch: Schema.String,
  }),
  Schema.Struct({ ...ThreadCreationFields, mode: Schema.Literal("checkout") }),
);

export type CreateThreadCommand = typeof CreateThreadCommand.Type;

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

const TerminalCursor = Schema.Int.pipe(Schema.greaterThanOrEqualTo(0));

const TerminalSize = {
  cols: Schema.Int.pipe(Schema.between(2, 500)),
  rows: Schema.Int.pipe(Schema.between(1, 300)),
};

export const TerminalCommand = Schema.Union(
  Schema.Struct({
    type: Schema.Literal("open-terminal"),
    threadId: Schema.UUID,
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
  session: Session,
  events: Schema.Array(TerminalEvent),
  cursor: TerminalCursor,
  watermark: TerminalCursor,
});

export type TerminalReplay = typeof TerminalReplay.Type;

export const Command = Schema.Union(
  SnapshotCommand,
  CreateProjectCommand,
  CreateThreadCommand,
  Schema.Struct({ type: Schema.Literal("refresh-thread"), threadId: Schema.UUID }),
  TerminalCommand,
  Schema.Struct({ type: Schema.Literal("tools") }),
  Schema.Struct({ type: Schema.Literal("forge-repositories"), query: ForgeQuery }),
  Schema.Struct({ type: Schema.Literal("forge-status"), provider: ForgeProvider }),
);

export type Command = typeof Command.Type;

export const Request = Schema.Struct({ id: Schema.String, command: Command });

export type Request = typeof Request.Type;

export const RequestField = Schema.Literal("name", "source", "branch", "repository");

export type RequestField = typeof RequestField.Type;

export const Response = Schema.Union(
  Schema.Struct({ id: Schema.String, type: Schema.Literal("snapshot"), snapshot: Snapshot }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("project-created"),
    snapshot: Snapshot,
    projectId: ProjectId,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("thread-created"),
    snapshot: Snapshot,
    threadId: Schema.UUID,
  }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("tools"),
    tools: Schema.Array(LocalTool),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("forge-repositories"), page: ForgePage }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("forge-status"), status: ForgeStatus }),
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal("error"),
    message: Schema.String,
    field: Schema.optional(RequestField),
    /** Index of the failing entry in the command's `sources`. */
    sourceIndex: Schema.optional(Schema.Int),
  }),
  Schema.Struct({ id: Schema.String, type: Schema.Literal("terminal-opened"), session: Session }),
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

export type Reply = Exclude<Response, { type: "snapshot-changed" | "terminal-event" }>;

export const decodeRequest = Schema.decodeUnknownSync(Request);
export const decodeResponse = Schema.decodeUnknownSync(Response);
export const decodeCommand = Schema.decodeUnknownSync(Command);
