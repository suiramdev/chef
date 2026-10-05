import { Schema } from "effect";

export const Machine = Schema.Struct({ id: Schema.String });

export type Machine = typeof Machine.Type;

export const ProjectId = Schema.UUID;
export const ProjectName = Schema.String.pipe(Schema.pattern(/\S/));
export const ForgeProvider = Schema.Literal("github", "gitlab", "gitea", "forgejo");

export type ForgeProvider = typeof ForgeProvider.Type;

/** Lowercase DNS name of a forge instance, without scheme, port, or path. */
export const ForgeHostname = Schema.String.pipe(
  Schema.pattern(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/),
  Schema.maxLength(253),
);

/** A forge instance; Settings › Forges turns hosts off by this identity. */
export const ForgeHost = Schema.Struct({ provider: ForgeProvider, hostname: ForgeHostname });

export type ForgeHost = typeof ForgeHost.Type;

/** A host signed in through a forge CLI; `login` is null when it couldn't be verified. */
export const ForgeSignIn = Schema.Struct({
  hostname: ForgeHostname,
  login: Schema.NullOr(Schema.String),
});

export type ForgeSignIn = typeof ForgeSignIn.Type;

/**
 * What a forge's CLI reports: `missing` when it isn't installed, `unavailable`
 * when it ran but its sign-ins couldn't be read (too old, timed out).
 */
export const ForgeStatus = Schema.Struct({
  provider: ForgeProvider,
  cli: Schema.Literal("installed", "missing", "unavailable"),
  signIns: Schema.Array(ForgeSignIn),
});

export type ForgeStatus = typeof ForgeStatus.Type;

export const Repository = Schema.Struct({
  id: Schema.UUID,
  name: Schema.String,
  repositoryPath: Schema.String,
  remoteUrl: Schema.NullOr(Schema.String),
  provider: Schema.NullOr(ForgeProvider),
  owner: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
});

export type Repository = typeof Repository.Type;

export const RepositoryLocation = Repository.pipe(
  Schema.omit("id"),
  Schema.extend(Schema.Struct({ gitDirectory: Schema.String })),
);

export type RepositoryLocation = typeof RepositoryLocation.Type;

export const Project = Schema.Struct({
  id: ProjectId,
  name: Schema.String,
  repositories: Schema.Array(Repository),
});

export type Project = typeof Project.Type;

export const ThreadId = Schema.UUID;

export const HarnessId = Schema.Literal("claude", "codex", "opencode", "amp");

export type HarnessId = typeof HarnessId.Type;

export const HarnessStatus = Schema.Struct({
  id: HarnessId,
  name: Schema.String,
  available: Schema.Boolean,
  version: Schema.NullOr(Schema.String),
  authentication: Schema.Literal("ready", "required", "unknown"),
  message: Schema.NullOr(Schema.String),
});

export type HarnessStatus = typeof HarnessStatus.Type;

export const ThreadWorkspace = Schema.Struct({
  repositoryId: Schema.UUID,
  branch: Schema.NullOr(Schema.NonEmptyString),
  workspacePath: Schema.NonEmptyString,
});

export type ThreadWorkspace = typeof ThreadWorkspace.Type;

/**
 * How a Thread arranges its Sessions: the active panel tab, the panel's share of the Thread view in
 * percent and the workspace its panels show. The daemon keeps it per Thread, so reopening restores
 * it. `repositoryId` is null until a workspace is chosen; a single workspace needs no choice.
 */
export const ThreadLayout = Schema.Struct({
  panel: Schema.Literal("terminal", "changes"),
  size: Schema.Number.pipe(Schema.between(15, 85)),
  repositoryId: Schema.NullOr(Schema.UUID),
});

export type ThreadLayout = typeof ThreadLayout.Type;

/** A new Thread shows its terminal below the conversation; the database column defaults match. */
export const defaultThreadLayout: ThreadLayout = {
  panel: "terminal",
  size: 40,
  repositoryId: null,
};

export const Thread = Schema.Struct({
  id: ThreadId,
  projectId: ProjectId,
  harnessId: Schema.NullOr(HarnessId),
  name: Schema.NonEmptyString,
  mode: Schema.Literal("worktree", "checkout"),
  workspaces: Schema.Array(ThreadWorkspace),
  layout: ThreadLayout,
});

export type Thread = typeof Thread.Type;

/** One CI check of a pull request, normalized from GitHub check runs and commit statuses. */
export const PullRequestCheck = Schema.Struct({
  name: Schema.String,
  state: Schema.Literal("pending", "success", "failure", "skipped"),
  url: Schema.NullOr(Schema.String),
});

export type PullRequestCheck = typeof PullRequestCheck.Type;

export const PullRequest = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  url: Schema.String,
  state: Schema.Literal("open", "draft", "merged", "closed"),
  checks: Schema.Array(PullRequestCheck),
});

export type PullRequest = typeof PullRequest.Type;

/** A GitHub repository and branch, such as `octo/engine` and `trunk`. */
export const GitHubBranch = Schema.Struct({ repository: Schema.String, branch: Schema.String });

export type GitHubBranch = typeof GitHubBranch.Type;

/**
 * What GitHub knows about a Thread workspace's branch. `none` names where creating a pull request
 * would publish the branch (`head`) and what it would target (`base`, absent without a default
 * branch). `unavailable` covers a missing gh, a missing sign-in or a failed lookup; its message
 * never contains CLI output.
 */
export const WorkspacePullRequest = Schema.Struct({
  repositoryId: Schema.UUID,
  branch: Schema.NullOr(Schema.NonEmptyString),
  result: Schema.Union(
    Schema.Struct({ status: Schema.Literal("found"), pullRequest: PullRequest }),
    Schema.Struct({
      status: Schema.Literal("none"),
      head: GitHubBranch,
      base: Schema.NullOr(GitHubBranch),
    }),
    Schema.Struct({ status: Schema.Literal("detached", "not-github") }),
    Schema.Struct({
      status: Schema.Literal("unavailable"),
      reason: Schema.Literal("missing-cli", "sign-in", "failed"),
      message: Schema.String,
    }),
  ),
});

export type WorkspacePullRequest = typeof WorkspacePullRequest.Type;

/** A path changed in the index, working tree, or untracked files of one workspace. */
export const ChangedFile = Schema.Struct({
  path: Schema.NonEmptyString,
  originalPath: Schema.NullOr(Schema.NonEmptyString),
  status: Schema.Literal(
    "added",
    "modified",
    "deleted",
    "renamed",
    "copied",
    "untracked",
    "conflicted",
  ),
  staged: Schema.Boolean,
});

export type ChangedFile = typeof ChangedFile.Type;

export const WorkspaceChanges = Schema.Struct({
  repositoryId: Schema.UUID,
  files: Schema.Array(ChangedFile),
});

export type WorkspaceChanges = typeof WorkspaceChanges.Type;

/** Binary content has no text projection; it is never rendered as a fictitious empty diff. */
export const WorkspaceFileDiff = Schema.Struct({
  repositoryId: Schema.UUID,
  file: ChangedFile,
  original: Schema.NullOr(Schema.String),
  modified: Schema.NullOr(Schema.String),
});

export type WorkspaceFileDiff = typeof WorkspaceFileDiff.Type;

const ConversationIdentity = {
  threadId: ThreadId,
  runId: Schema.UUID,
  sequence: Schema.Int.pipe(Schema.greaterThanOrEqualTo(1)),
  createdAt: Schema.String,
};

export const ConversationStatus = Schema.Literal(
  "preparing",
  "running",
  "awaiting-approval",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
);

export type ConversationStatus = typeof ConversationStatus.Type;

export const ApprovalQuestion = Schema.Struct({
  question: Schema.String,
  options: Schema.Array(Schema.Struct({ label: Schema.String, description: Schema.String })),
  multiSelect: Schema.Boolean,
});

export type ApprovalQuestion = typeof ApprovalQuestion.Type;

export const ConversationEvent = Schema.Union(
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("message-start"),
    messageId: Schema.UUID,
    role: Schema.Literal("user", "assistant"),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("message-delta"),
    messageId: Schema.UUID,
    text: Schema.String,
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("message-end"),
    messageId: Schema.UUID,
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("run-status"),
    status: ConversationStatus,
    message: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("approval-requested"),
    approvalId: Schema.String,
    toolName: Schema.String,
    input: Schema.String,
    questions: Schema.optional(Schema.Array(ApprovalQuestion)),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("approval-resolved"),
    approvalId: Schema.String,
    decision: Schema.Literal("allow", "deny"),
  }),
  /** A child Run delegated by `parentRunId` through Chef; its own events carry its `runId`. */
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("run-started"),
    parentRunId: Schema.UUID,
    task: Schema.String,
    tools: Schema.Array(Schema.String),
  }),
);

export type ConversationEvent = typeof ConversationEvent.Type;

/** A shell the daemon runs in a Thread workspace; its output is a durable, replayable history. */
export const TerminalSession = Schema.Struct({
  id: Schema.UUID,
  threadId: ThreadId,
  repositoryId: Schema.optional(Schema.NullOr(Schema.UUID)),
  kind: Schema.Literal("terminal"),
  executionId: Schema.UUID,
  status: Schema.Literal("running", "exited", "interrupted"),
  exitCode: Schema.NullOr(Schema.Int),
  /** Runtime-only warning when a stopped shell's final history could not be saved. */
  failure: Schema.optional(Schema.String),
});

export type TerminalSession = typeof TerminalSession.Type;

/**
 * The review of one Thread workspace's Git changes: one per Thread and Repository, with the file
 * last selected for its diff. It runs no process; its content is read from Git when shown.
 */
export const DiffSession = Schema.Struct({
  id: Schema.UUID,
  threadId: ThreadId,
  repositoryId: Schema.UUID,
  kind: Schema.Literal("diff"),
  file: Schema.NullOr(Schema.Struct({ path: Schema.NonEmptyString, staged: Schema.Boolean })),
});

export type DiffSession = typeof DiffSession.Type;

/** A restorable panel of a Thread. */
export const Session = Schema.Union(TerminalSession, DiffSession);

export type Session = typeof Session.Type;

const TerminalEventIdentity = {
  sessionId: Schema.UUID,
  executionId: Schema.UUID,
  sequence: Schema.Int.pipe(Schema.greaterThanOrEqualTo(1)),
};

export const TerminalEvent = Schema.Union(
  Schema.Struct({
    ...TerminalEventIdentity,
    type: Schema.Literal("data"),
    data: Schema.String.pipe(Schema.maxLength(16384)),
  }),
  Schema.Struct({
    ...TerminalEventIdentity,
    type: Schema.Literal("exit"),
    status: Schema.Literal("exited", "interrupted"),
    exitCode: Schema.NullOr(Schema.Int),
  }),
);

export type TerminalEvent = typeof TerminalEvent.Type;

function folderName(input: string, fallback: string): string {
  const name = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 64)
    .replace(/[-._]+$/, "");

  return name || fallback;
}

/** Folder that holds a Project's cloned Repositories inside Chef's projects directory. */
export function projectFolderName(projectName: string): string {
  return folderName(projectName, "project");
}

/** Default checkout folder for a clone URL, local path, or scp-like Git address. */
export function cloneFolderName(url: string): string {
  const last =
    url
      .split(/[/\\:]/)
      .filter(Boolean)
      .at(-1) ?? "";

  return folderName(last.replace(/\.git$/i, ""), "repository");
}

export const LocalTool = Schema.Struct({
  id: Schema.Literal("git", "gh", "glab", "tea", "fj", "codex", "claude", "opencode", "amp"),
  category: Schema.Literal("git", "forge", "harness"),
  status: Schema.Literal("installed", "missing", "error"),
  version: Schema.NullOr(Schema.String),
});

export type LocalTool = typeof LocalTool.Type;

export const ForgeRepository = Schema.Struct({
  fullName: Schema.String,
  name: Schema.String,
  url: Schema.String,
  owner: Schema.String,
  avatarUrl: Schema.NullOr(Schema.String),
});

export type ForgeRepository = typeof ForgeRepository.Type;
