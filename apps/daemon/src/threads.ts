import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { Repository, ThreadWorkspace } from "@chef/domain";
import { Effect, Either, Option } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "./errors";
import { RepositoryError } from "./projects";

/** Wait for the process group to close before rollback can touch its files. */
function git(
  directory: string,
  args: string[],
  signal?: AbortSignal,
  environment: Readonly<NodeJS.ProcessEnv> = process.env,
): Promise<string> {
  signal?.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = spawn("git", ["-C", directory, ...args], {
    env: {
      ...Object.fromEntries(
        Object.entries(environment).filter(
          ([key]) => !(process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"),
        ),
      ),
      GIT_TERMINAL_PROMPT: "0",
    },
    stdio: ["ignore", "pipe", "ignore"],
    detached: process.platform !== "win32",
  });

  let stdout = "";
  let failure: Error | undefined;
  const stop = () => {
    const pid = child.pid;

    if (pid === undefined) return;
    Effect.runSync(
      Effect.ignore(
        Effect.try(() => process.kill(process.platform === "win32" ? pid : -pid, "SIGKILL")),
      ),
    );
  };

  // Cleanup is independent of the aborted request, but every Git process remains bounded.
  const timer = setTimeout(
    () => {
      failure = new Error("Git command timed out");
      stop();
    },
    signal ? 120000 : 5000,
  );

  signal?.addEventListener("abort", stop, { once: true });
  child.stdout.on("data", (data: Buffer) => {
    stdout += data.toString();
  });

  child.once("error", (error) => {
    failure = error;
  });

  child.once("close", (code) => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);

    if (signal?.aborted) reject(signal.reason);
    else if (failure || code !== 0) reject(failure ?? new Error("Git command failed"));
    else resolve(stdout.replace(/\r?\n$/, ""));
  });

  return promise;
}

/** Inspect only: opening a checkout never acquires Git resources. */
export function inspectThreadCheckout(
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

      // A symbolic branch can be unborn; an empty branch must be a real detached HEAD.
      if (!branch)
        yield* attempt(() =>
          git(workspacePath, ["rev-parse", "--verify", "HEAD^{commit}"], signal),
        );

      return { workspacePath, branch: branch || null };
    }).pipe(
      Effect.mapError(
        () =>
          new RepositoryError(
            "This Thread checkout is unavailable. Check its path, permissions and Git installation, then refresh.",
            "repository",
          ),
      ),
    ),
  );
}

/** Codex can inherit an external worktree's main-checkout trust; inspect before native loading. */
export function readGitTrustRoots(
  directory: string,
  signal: AbortSignal,
  environment: Readonly<NodeJS.ProcessEnv>,
): Promise<readonly string[]> {
  return runPromise(
    Effect.gen(function* () {
      const canonical = yield* attempt(() => realpath(directory));
      let ancestor = canonical;

      for (;;) {
        signal.throwIfAborted();
        const metadata = yield* attempt(() => lstat(join(ancestor, ".git"))).pipe(
          noneOnErrorCode("ENOENT"),
        );

        if (Option.isSome(metadata)) {
          const output = yield* attempt(() =>
            git(
              canonical,
              ["-c", "core.fsmonitor=false", "worktree", "list", "--porcelain", "-z"],
              signal,
              environment,
            ),
          );

          const separator = output.indexOf("\0");
          const first = separator === -1 ? output : output.slice(0, separator);

          if (!first.startsWith("worktree "))
            return yield* Effect.fail(
              new Error("Git did not identify this checkout's trust root."),
            );

          return [yield* attempt(() => realpath(first.slice("worktree ".length)))];
        }

        const parent = dirname(ancestor);

        if (parent === ancestor) return [];
        ancestor = parent;
      }
    }),
  );
}

/** Resources remain owned until the durable insert succeeds, including during shutdown. */
export function withWorktree(
  repository: Repository,
  branch: string,
  worktreesDirectory: string,
  save: (workspace: ThreadWorkspace) => Promise<void>,
  signal: AbortSignal,
): Promise<ThreadWorkspace> {
  const active = Effect.try({ try: () => signal.throwIfAborted(), catch: (cause) => cause });

  return runPromise(
    Effect.gen(function* () {
      yield* active;

      if (!branch || branch.startsWith("-") || branch === "HEAD")
        return yield* Effect.fail(
          new RepositoryError("Enter a valid new Git branch name.", "branch"),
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

      const head = yield* attempt(() =>
        git(repository.repositoryPath, ["rev-parse", "--verify", "HEAD^{commit}"], signal),
      ).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              "This Repository needs an accessible checkout and an initial commit before creating a Thread.",
              "repository",
            ),
        ),
      );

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

      const id = randomUUID();

      yield* attempt(() => mkdir(worktreesDirectory, { recursive: true })).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              "Chef can't create its worktrees folder. Check the data directory permissions.",
              "repository",
            ),
        ),
      );

      const workspacePath = join(yield* attempt(() => realpath(worktreesDirectory)), id);
      const workspace: ThreadWorkspace = {
        repositoryId: repository.id,
        branch,
        workspacePath,
      };

      // Exclusive mkdir must succeed before any resource belongs to this request.
      yield* attempt(() => mkdir(workspacePath)).pipe(
        Effect.mapError(
          () =>
            new RepositoryError(
              "Chef couldn't reserve a new workspace. Check the data directory permissions and try again.",
              "repository",
            ),
        ),
      );

      const reserved = yield* attempt(() => lstat(workspacePath));
      let branchOwned = false;
      const acquisitionReason = `chef-thread-create:${randomUUID()}`;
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

            if (worktrees.split("\0").includes(`worktree ${workspacePath}`))
              yield* attempt(() =>
                git(repository.repositoryPath, ["worktree", "remove", "--force", workspacePath]),
              );
          }

          if (Option.isSome(current))
            yield* attempt(() => rm(workspacePath, { recursive: true, force: true }));
        }

        if (branchOwned) {
          // Git compares under its ref lock: a branch moved by someone else is never deleted.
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
              `Thread creation failed and Git couldn't finish cleanup. Inspect branch "${branch}" and workspace "${workspacePath}" before trying again; check Git hooks, locks and permissions. Chef will not delete resources whose ownership changed.`,
              "repository",
            ),
        ),
      );

      return yield* Effect.gen(function* () {
        yield* active;
        // A unique reflog entry lets us establish ownership even if cancellation races
        // the successful ref mutation and arrives before Git's exit status.
        const acquired = yield* attempt(() =>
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
        ).pipe(Effect.either);

        if (Either.isLeft(acquired)) {
          const reason = yield* attempt(() =>
            git(repository.repositoryPath, [
              "reflog",
              "show",
              "-1",
              "--format=%gs",
              `refs/heads/${branch}`,
            ]),
          ).pipe(Effect.either);

          if (Either.isLeft(reason))
            return yield* Effect.fail(
              new RepositoryError(
                `Git couldn't confirm ownership of branch "${branch}" after interrupted creation. Inspect that branch and Git hooks or locks before trying again; Chef has not deleted an unverified branch.`,
                "branch",
              ),
            );

          branchOwned = reason.right === acquisitionReason;

          return yield* Effect.fail(
            new RepositoryError(
              signal.aborted
                ? "Thread creation was interrupted by service shutdown."
                : "This branch already exists or cannot be created. Choose another branch name and check repository permissions.",
              "branch",
            ),
          );
        }

        branchOwned = true;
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

        yield* active;
        yield* attempt(() => save(workspace));

        return workspace;
      }).pipe(Effect.tapErrorCause(() => release));
    }),
  );
}
