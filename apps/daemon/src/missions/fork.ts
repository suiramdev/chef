import { cp, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { MissionWorkspace, Repository } from "@chef/domain";
import { Effect } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { git } from "./git";
import { withFreeBranch, withWorktree } from "./worktrees";

const forkBranch = "chef/fork";

function copyUncommitted(source: string, target: string, signal: AbortSignal): Promise<void> {
  return runPromise(
    Effect.gen(function* () {
      const stash = yield* attempt(() => git(source, ["stash", "create"], signal));

      if (stash) yield* attempt(() => git(target, ["stash", "apply", "--index", stash], signal));

      const untracked = yield* attempt(() =>
        git(source, ["ls-files", "--others", "--exclude-standard", "-z"], signal),
      );

      for (const file of untracked.split("\0").filter(Boolean)) {
        yield* attempt(() => mkdir(dirname(join(target, file)), { recursive: true }));
        yield* attempt(() =>
          cp(join(source, file), join(target, file), {
            verbatimSymlinks: true,
            preserveTimestamps: true,
          }),
        );
      }
    }).pipe(
      Effect.mapError(
        () =>
          new RepositoryError(
            "Chef couldn't copy the Mission's uncommitted changes into the fork. Check the workspace for conflicts or permissions, then try again.",
            "repository",
          ),
      ),
    ),
  );
}

export function forkWorkspaces(
  repositories: ReadonlyArray<Repository>,
  sources: ReadonlyArray<MissionWorkspace>,
  missionDirectory: string,
  save: (workspaces: ReadonlyArray<MissionWorkspace>) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  const prepared: MissionWorkspace[] = [];
  const pending = sources.flatMap((source) => {
    const repository = repositories.find((item) => item.id === source.repositoryId);

    return repository ? [{ source, repository }] : [];
  });

  const acquire = async (index: number): Promise<void> => {
    signal.throwIfAborted();
    const next = pending[index];

    if (!next) return save(prepared);

    const { source, repository } = next;
    const commit = await git(source.workspacePath, ["rev-parse", "HEAD"], signal).catch(() => {
      throw new RepositoryError(
        `The workspace of ${repository.name} is unavailable, so Chef can't fork it. Restore it and try again.`,
        "repository",
      );
    });

    await withFreeBranch(
      [repository.repositoryPath],
      source.branch ?? forkBranch,
      async (branch) => {
        await withWorktree(
          repository,
          { kind: "commit", branch, commit },
          missionDirectory,
          async (workspace) => {
            await copyUncommitted(source.workspacePath, workspace.workspacePath, signal);
            prepared.push(workspace);
            await acquire(index + 1);
          },
          signal,
        );
      },
      signal,
    );
  };

  return acquire(0);
}
