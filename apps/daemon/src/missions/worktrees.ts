import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, rm, rmdir } from "node:fs/promises";
import { join, sep } from "node:path";

import { worktreeFolderName, type Repository, type MissionWorkspace } from "@chef/domain";
import { Effect, Result, Option } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt, noneOnErrorCode, runPromise } from "../shared/errors";
import {
  checkedOutAt,
  checkedOutMessage,
  existingHead,
  freeMissionBranch,
  latestBase,
} from "./branches";
import { git } from "./git";
import { requireSetup } from "./worktree-setup";

export function inspectMissionCheckout(
  directory: string,
  signal: AbortSignal,
): Promise<{ workspacePath: string; branch: string | null }> {
  return runPromise(
    Effect.gen(function* () {
      const inside = yield* attempt(() =>
        git(directory, ["rev-parse", "--is-inside-work-tree"], signal),
      );

      if (inside !== "true") return yield* Effect.fail(new Error("Not a checkout"));
      const root = yield* attempt(() => git(directory, ["rev-parse", "--show-toplevel"], signal));
      const workspacePath = yield* attempt(() => realpath(root));
      const branch = yield* attempt(() => git(workspacePath, ["branch", "--show-current"], signal));

      if (!branch)
        yield* attempt(() =>
          git(workspacePath, ["rev-parse", "--verify", "HEAD^{commit}"], signal),
        );

      return { workspacePath, branch: branch || null };
    }).pipe(
      Effect.mapError(
        () =>
          new RepositoryError(
            "This Mission checkout is unavailable. Check its path, permissions and Git installation, then refresh.",
            "repository",
          ),
      ),
    ),
  );
}

// SAFETY: exclusive reservation; never reuse or remove a folder Chef did not just create.
const reserveWorktree = (missionDirectory: string, folder: string) =>
  Effect.gen(function* () {
    for (let suffix = 1; suffix <= 100; suffix++) {
      const destination = join(missionDirectory, suffix === 1 ? folder : `${folder}-${suffix}`);
      const created = yield* attempt(() => mkdir(destination)).pipe(noneOnErrorCode("EEXIST"));

      if (Option.isSome(created)) return destination;
    }

    return yield* Effect.fail(new Error("No free worktree folder"));
  }).pipe(
    Effect.mapError(
      () =>
        new RepositoryError(
          "Chef couldn't reserve a new workspace. Check the data directory permissions and try again.",
          "repository",
        ),
    ),
  );

class BranchTakenError extends RepositoryError {}

const branchRetries = 100;

export function withFreeBranch(
  repositoryPaths: readonly string[],
  branch: string,
  acquire: (branch: string) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  return runPromise(
    attempt(() => freeMissionBranch(repositoryPaths, branch, signal)).pipe(
      Effect.flatMap((free) => attempt(() => acquire(free))),
      Effect.retry({ while: (cause) => cause instanceof BranchTakenError, times: branchRetries }),
      Effect.mapError((cause) =>
        cause instanceof BranchTakenError ? new RepositoryError(cause.message, cause.field) : cause,
      ),
    ),
  );
}

export type WorktreeSource =
  | { kind: "new"; branch: string; base: string | null }
  | { kind: "commit"; branch: string; commit: string }
  | { kind: "existing"; branch: string };

export function withWorktree(
  repository: Repository,
  source: WorktreeSource,
  missionDirectory: string,
  save: (workspace: MissionWorkspace) => Promise<void>,
  signal: AbortSignal,
): Promise<MissionWorkspace> {
  const active = Effect.try({ try: () => signal.throwIfAborted(), catch: (cause) => cause });

  return runPromise(
    Effect.gen(function* () {
      yield* active;
      const { branch } = source;

      if (!branch || branch.startsWith("-") || branch === "HEAD")
        return yield* Effect.fail(
          new RepositoryError(
            source.kind === "existing"
              ? "Choose a Git branch."
              : "Enter a valid new Git branch name.",
            "branch",
          ),
        );

      const inside = yield* attempt(() =>
        git(repository.repositoryPath, ["rev-parse", "--is-inside-work-tree"], signal),
      ).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              "This Repository checkout is unavailable. Check its path, permissions and Git installation.",
              "repository",
            ),
        ),
      );

      if (inside !== "true")
        return yield* Effect.fail(
          new RepositoryError(
            "Choose an available Repository checkout belonging to this Project.",
            "repository",
          ),
        );

      const resolve = (ref: string) =>
        attempt(() =>
          git(repository.repositoryPath, ["rev-parse", "--verify", `${ref}^{commit}`], signal),
        );

      if (source.kind === "existing") {
        const owner = yield* checkedOutAt(repository.repositoryPath, branch, signal).pipe(
          Effect.orElseSucceed(() => null),
        );

        if (owner !== null)
          return yield* Effect.fail(
            new RepositoryError(checkedOutMessage(branch, owner), "branch"),
          );
      }

      const existing =
        source.kind === "existing"
          ? yield* existingHead(repository.repositoryPath, branch, signal).pipe(
              Effect.orElseSucceed(() => null),
            )
          : null;

      if (source.kind === "existing" && existing === null)
        return yield* Effect.fail(
          new RepositoryError(
            `Branch "${branch}" no longer exists in ${repository.name}. Choose another branch.`,
            "branch",
          ),
        );

      const base = source.kind === "new" ? source.base : null;
      const head =
        existing?.head ??
        (yield* (
          source.kind === "commit"
            ? resolve(source.commit)
            : base === null
              ? resolve("HEAD")
              : latestBase(repository.repositoryPath, base, signal)
        ).pipe(
          Effect.mapError(
            () =>
              new RepositoryError(
                base === null
                  ? "This Repository needs an accessible checkout and an initial commit before creating a Mission."
                  : `Branch "${base}" no longer exists in ${repository.name}. Choose another base branch.`,
                "repository",
              ),
          ),
        ));

      yield* attempt(() =>
        git(repository.repositoryPath, ["check-ref-format", `refs/heads/${branch}`], signal),
      ).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              "Enter a valid new Git branch name (for example feature/login).",
              "branch",
            ),
        ),
      );

      yield* attempt(() => mkdir(missionDirectory, { recursive: true })).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              "Chef can't create its worktrees folder. Check the data directory permissions.",
              "repository",
            ),
        ),
      );

      const workspacePath = yield* reserveWorktree(
        yield* attempt(() => realpath(missionDirectory)),
        worktreeFolderName(repository.name),
      );

      const workspace: MissionWorkspace = {
        repositoryId: repository.id,
        branch,
        workspacePath,
      };

      const reserved = yield* attempt(() => lstat(workspacePath));
      let branchOwned = false;
      const acquisitionReason = `chef-mission-create:${randomUUID()}`;
      let worktreeAttempted = false;
      const release = Effect.gen(function* () {
        const current = yield* attempt(() => lstat(workspacePath)).pipe(noneOnErrorCode("ENOENT"));
        const stillOwned =
          Option.isNone(current) ||
          (current.value.dev === reserved.dev && current.value.ino === reserved.ino);

        if (stillOwned) {
          if (worktreeAttempted) {
            const worktrees = yield* attempt(() =>
              git(repository.repositoryPath, ["worktree", "list", "--porcelain", "-z"]),
            );

            if (worktrees.split("\0").includes(`worktree ${workspacePath.replaceAll(sep, "/")}`))
              yield* attempt(() =>
                git(repository.repositoryPath, ["worktree", "remove", "--force", workspacePath]),
              );
          }

          if (Option.isSome(current))
            yield* attempt(() => rm(workspacePath, { recursive: true, force: true }));

          yield* attempt(() => rmdir(missionDirectory)).pipe(
            noneOnErrorCode("ENOTEMPTY"),
            noneOnErrorCode("EEXIST"),
            noneOnErrorCode("ENOENT"),
          );
        }

        if (branchOwned) {
          // SAFETY: Git compares under its ref lock so a branch moved by someone else is never deleted.
          yield* attempt(() =>
            git(repository.repositoryPath, [
              "update-ref",
              "--no-deref",
              "-d",
              `refs/heads/${branch}`,
              head,
            ]),
          );
        }
      }).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              `Mission creation failed and Git couldn't finish cleanup. Inspect branch "${branch}" and workspace "${workspacePath}" before trying again; check Git hooks, locks and permissions. Chef will not delete resources whose ownership changed.`,
              "repository",
            ),
        ),
      );

      return yield* Effect.gen(function* () {
        yield* active;
        const reuse = existing?.local === true;
        const acquired = yield* (
          reuse
            ? Effect.void
            : attempt(() =>
                git(
                  repository.repositoryPath,
                  [
                    "update-ref",
                    "--no-deref",
                    "--create-reflog",
                    "-m",
                    acquisitionReason,
                    `refs/heads/${branch}`,
                    head,
                    "0".repeat(head.length),
                  ],
                  signal,
                ),
              )
        ).pipe(Effect.result);

        if (Result.isFailure(acquired)) {
          const reason = yield* attempt(() =>
            git(repository.repositoryPath, [
              "reflog",
              "show",
              "-1",
              "--format=%gs",
              `refs/heads/${branch}`,
            ]),
          ).pipe(Effect.result);

          if (Result.isFailure(reason))
            return yield* Effect.fail(
              new RepositoryError(
                `Git couldn't confirm ownership of branch "${branch}" after interrupted creation. Inspect that branch and Git hooks or locks before trying again; Chef has not deleted an unverified branch.`,
                "branch",
              ),
            );

          branchOwned = reason.success === acquisitionReason;

          const Failure =
            signal.aborted || branchOwned || source.kind === "existing"
              ? RepositoryError
              : BranchTakenError;

          return yield* Effect.fail(
            new Failure(
              signal.aborted
                ? "Mission creation was interrupted by service shutdown."
                : "This branch already exists or cannot be created. Choose another branch name and check repository permissions.",
              "branch",
            ),
          );
        }

        branchOwned = !reuse;
        yield* active;
        worktreeAttempted = true;
        yield* attempt(() =>
          git(repository.repositoryPath, ["worktree", "add", "--", workspacePath, branch], signal),
        ).pipe(
          Effect.mapError(
            () =>
              new RepositoryError(
                "Couldn't create the worktree. Check repository permissions, checkout filters and Git hooks, then try again.",
                "repository",
              ),
          ),
        );

        const checkedOutBranch = yield* attempt(() =>
          git(workspacePath, ["symbolic-ref", "HEAD"], signal),
        );

        if (checkedOutBranch !== `refs/heads/${branch}`)
          return yield* Effect.fail(
            new RepositoryError(
              "Git didn't check out the requested branch. Check conflicting Git refs and try another branch name.",
              "branch",
            ),
          );

        if (existing?.upstream && !existing.local)
          yield* attempt(() =>
            git(
              repository.repositoryPath,
              ["branch", "--set-upstream-to", `origin/${branch}`, branch],
              signal,
            ),
          ).pipe(Effect.ignore);

        if (repository.worktreeSetup) yield* attempt(() => requireSetup(workspacePath, signal));

        yield* active;
        yield* attempt(() => save(workspace));

        return workspace;
      }).pipe(Effect.tapCause(() => release));
    }),
  );
}
