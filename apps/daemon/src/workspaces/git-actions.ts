import type { MissionWorkspace, WorkspaceChanges, WorkspaceGitAction } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { runOperation } from "../plugins/operations";
import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { changedFiles, publishRemote, readWorkspaceChanges } from "./changes";
import { assertWorkspace, git, gitText } from "./git";

const busy = new Set<string>();
const maxOutput = 4 * 1024 * 1024;
const networkTimeout = 120_000;

type Failure = { pattern: RegExp; message: string };

const failures: ReadonlyArray<Failure> = [
  {
    pattern: /\[rejected\]|non-fast-forward|fetch first/i,
    message: "The remote branch has commits you don't have yet. Pull, then push again.",
  },
  {
    pattern: /not possible to fast-forward|diverging branches|have diverged/i,
    message:
      "This branch and its upstream have diverged. Merge or rebase in a terminal, or ask the agent, then try again.",
  },
  {
    pattern: /please tell me who you are|author identity unknown/i,
    message: "Git doesn't know who you are. Set user.name and user.email, then commit again.",
  },
  {
    pattern: /authentication failed|could not read username|permission denied \(publickey/i,
    message: "Git couldn't sign in to the remote. Check your credentials, then try again.",
  },
  {
    pattern: /could not resolve host|unable to access|connection (timed out|refused)/i,
    message: "Git couldn't reach the remote. Check your connection, then try again.",
  },
  {
    pattern: /would be overwritten by merge/i,
    message: "Pulling would overwrite your local changes. Commit or discard them, then pull again.",
  },
];

const GitFailure = Schema.Struct({
  killed: Schema.optional(Schema.Boolean),
  stderr: Schema.optional(Schema.Union([Schema.String, Schema.instanceOf(Buffer)])),
});

const gitFailure = Schema.decodeUnknownOption(GitFailure);

function failureMessage(cause: unknown, fallback: string): string {
  if (cause instanceof RepositoryError) return cause.message;
  const failure = Option.getOrElse(gitFailure(cause), () => ({ killed: false, stderr: "" }));

  if (failure.killed)
    return "Git took too long and was stopped. Try again, or run the command in a terminal.";

  const stderr = String(failure.stderr ?? "");
  const known = failures.find((failure) => failure.pattern.test(stderr));

  if (known) return known.message;
  const detail = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^(hint|remote):/i.test(line))
    .map((line) => line.replace(/^(error|fatal):\s*/i, ""))
    .join(" ")
    .slice(0, 300);

  return detail ? `${fallback} Git said: ${detail}` : fallback;
}

const fallbacks: Record<WorkspaceGitAction["kind"], string> = {
  stage: "Couldn't stage these files.",
  unstage: "Couldn't unstage these files.",
  discard: "Couldn't discard these changes.",
  commit: "Couldn't commit.",
  push: "Couldn't push this branch.",
  pull: "Couldn't pull from the upstream branch.",
  fetch: "Couldn't fetch from the remote.",
};

async function push(path: string, signal: AbortSignal): Promise<void> {
  const branch = await gitText(path, ["symbolic-ref", "--quiet", "--short", "HEAD"], signal);

  if (!branch) throw new RepositoryError("Check out a branch before pushing.");
  const upstream = await gitText(
    path,
    ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
    signal,
  );

  if (upstream) {
    await git(path, ["push", "--quiet"], signal, maxOutput, networkTimeout);

    return;
  }

  const remote = await publishRemote(path, branch, signal);

  if (!remote) throw new RepositoryError("Add a Git remote to publish this branch.");
  await git(
    path,
    ["push", "--quiet", "--set-upstream", remote, `refs/heads/${branch}:refs/heads/${branch}`],
    signal,
    maxOutput,
    networkTimeout,
  );
}

async function perform(
  workspace: MissionWorkspace,
  action: WorkspaceGitAction,
  signal: AbortSignal,
): Promise<void> {
  const path = workspace.workspacePath;
  const run = (args: string[], timeout = 30_000) => git(path, args, signal, maxOutput, timeout);

  await assertWorkspace(workspace, signal);

  if (action.kind === "stage" || action.kind === "unstage" || action.kind === "discard") {
    // SAFETY: paths are renderer-supplied; act only on entries Git reports as changed.
    const requested = new Set(action.paths);
    const targets = (await changedFiles(workspace, signal)).filter(
      (file) => requested.has(file.path) && file.staged === (action.kind === "unstage"),
    );

    if (new Set(targets.map((file) => file.path)).size !== requested.size)
      throw new RepositoryError("Some of these changes are gone. Refresh, then try again.");

    if (action.kind === "stage") {
      await run(["add", "--all", "--", ...requested]);

      return;
    }

    if (action.kind === "unstage") {
      const paths = [
        ...new Set(
          targets.flatMap((file) => [file.path, ...(file.originalPath ? [file.originalPath] : [])]),
        ),
      ];

      if (await gitText(path, ["rev-parse", "--verify", "--quiet", "HEAD"], signal))
        await run(["restore", "--staged", "--", ...paths]);
      else await run(["rm", "--cached", "--quiet", "-r", "--", ...paths]);

      return;
    }

    if (targets.some((file) => file.status === "conflicted"))
      throw new RepositoryError("Resolve conflicted files instead of discarding them.");

    const untracked = targets
      .filter((file) => file.status === "untracked")
      .map((file) => file.path);

    const tracked = targets.filter((file) => file.status !== "untracked").map((file) => file.path);

    if (tracked.length) await run(["restore", "--worktree", "--", ...tracked]);
    if (untracked.length) await run(["clean", "--force", "--quiet", "--", ...untracked]);

    return;
  }

  if (action.kind === "commit") {
    const files = await changedFiles(workspace, signal);
    const message = action.message.trim();

    if (files.some((file) => file.status === "conflicted"))
      throw new RepositoryError("Resolve conflicted files before committing.");

    if (!message && !action.amend) throw new RepositoryError("Write a commit message first.");
    if (!action.amend && !files.some((file) => file.staged)) {
      if (files.length === 0) throw new RepositoryError("There's nothing to commit.");
      await run(["add", "--all"]);
    }

    await run(
      [
        "commit",
        "--quiet",
        ...(action.amend ? ["--amend"] : []),
        ...(message ? ["--message", message] : ["--no-edit"]),
      ],
      networkTimeout,
    );

    if (action.push) await push(path, signal);

    return;
  }

  if (action.kind === "push") return push(path, signal);

  if (action.kind === "pull") {
    if (
      !(await gitText(
        path,
        ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
        signal,
      ))
    )
      throw new RepositoryError("Publish this branch before pulling.");

    await run(["pull", "--quiet", "--ff-only"], networkTimeout);

    return;
  }

  if (!(await gitText(path, ["remote"], signal)))
    throw new RepositoryError("This repository has no remote to fetch from.");

  await run(["fetch", "--quiet", "--prune"], networkTimeout);
}

async function runAlone(
  workspace: MissionWorkspace,
  action: WorkspaceGitAction,
  signal: AbortSignal,
): Promise<void> {
  const key = workspace.workspacePath;

  if (busy.has(key))
    throw new RepositoryError("Another Git action is still running in this workspace.");

  busy.add(key);

  await runPromise(
    attempt(() => perform(workspace, action, signal)).pipe(
      Effect.mapError(
        (cause) => new RepositoryError(failureMessage(cause, fallbacks[action.kind])),
      ),
      Effect.ensuring(Effect.sync(() => busy.delete(key))),
    ),
  );
}

export async function runWorkspaceGit(
  missionId: string,
  workspace: MissionWorkspace,
  action: WorkspaceGitAction,
  signal: AbortSignal,
): Promise<WorkspaceChanges> {
  if (action.kind === "commit") {
    const { message, amend, push } = action;

    await runOperation(
      "changes.commit",
      { missionId, repositoryId: workspace.repositoryId, message, amend, push },
      async (input) => {
        await runAlone(workspace, { ...action, ...input }, signal);

        return gitText(workspace.workspacePath, ["rev-parse", "HEAD"], signal);
      },
      (commit) => ({ commit }),
    );
  } else await runAlone(workspace, action, signal);

  return readWorkspaceChanges(workspace, signal);
}
