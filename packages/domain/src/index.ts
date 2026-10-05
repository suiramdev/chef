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

export const Thread = Schema.Struct({
  id: ThreadId,
  projectId: ProjectId,
  repositoryId: Schema.UUID,
  name: Schema.NonEmptyString,
  mode: Schema.Literal("worktree", "checkout"),
  branch: Schema.NullOr(Schema.NonEmptyString),
  workspacePath: Schema.NonEmptyString,
});

export type Thread = typeof Thread.Type;

export const Session = Schema.Struct({
  id: Schema.UUID,
  threadId: ThreadId,
  kind: Schema.Literal("terminal"),
  executionId: Schema.UUID,
  status: Schema.Literal("running", "exited", "interrupted"),
  exitCode: Schema.NullOr(Schema.Int),
  /** Runtime-only warning when a stopped shell's final history could not be saved. */
  failure: Schema.optional(Schema.String),
});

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
  id: Schema.Literal("git", "gh", "glab", "tea", "fj", "codex", "claude", "opencode"),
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
