import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";

import { worktreeFolderName, type Repository, type MissionWorkspace } from "@chef/domain";
import { Effect, Result, Option } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "./errors";
import { withoutGitEnvironment } from "./processes";
import { RepositoryError } from "./projects";

function git(directory: string, args: string[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = spawn("git", ["-C", directory, ...args], {
    env: {
      ...withoutGitEnvironment(process.env),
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

// SAFETY: callers pass only paths inside Chef's worktrees folder, and Git refuses to remove a main working tree.
export function removeMissionWorktree(workspacePath: string, signal: AbortSignal): Promise<void> {
  return runPromise(
    Effect.gen(function* () {
      const present = yield* attempt(() => lstat(workspacePath)).pipe(noneOnErrorCode("ENOENT"));

      if (Option.isNone(present)) return;
      const directory = yield* attempt(() => realpath(workspacePath));
      const topLevel = yield* attempt(() =>
        git(directory, ["rev-parse", "--show-toplevel"], signal),
      ).pipe(Effect.option);

      if (!Option.exists(topLevel, (path) => path === directory)) {
        yield* attempt(() => rm(workspacePath, { recursive: true, force: true }));

        return;
      }

      yield* attempt(() =>
        git(workspacePath, ["worktree", "remove", "--force", workspacePath], signal),
      );
    }).pipe(
      Effect.mapError(
        () =>
          new RepositoryError(
            `Couldn't remove the worktree at ${workspacePath}. Close programs using it and check for Git locks, then try again.`,
          ),
      ),
    ),
  );
}

function gitDefaultBranch(
  repositoryPath: string,
  branches: ReadonlyArray<string>,
  signal: AbortSignal,
): Effect.Effect<string | null> {
  return attempt(() =>
    git(repositoryPath, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], signal),
  ).pipe(
    Effect.map((remoteHead) => remoteHead.replace(/^origin\//, "")),
    Effect.orElseSucceed(() => ""),
    Effect.map(
      (remoteHead) =>
        [remoteHead, "main", "master"].find((branch) => branch && branches.includes(branch)) ??
        null,
    ),
  );
}

const originFetchFreshFor = 60_000;
const originFetches = new Map<string, { readonly at: number; readonly pending?: Promise<void> }>();

// SAFETY: branch pickers open often, so origin is fetched at most once a minute per Repository and concurrent pickers share the fetch in flight; a failed or offline fetch also counts, so an unreachable origin never blocks every listing.
function fetchOrigin(repositoryPath: string, signal: AbortSignal): Promise<void> {
  const previous = originFetches.get(repositoryPath);

  if (previous?.pending) return previous.pending;
  if (previous && Date.now() - previous.at < originFetchFreshFor) return Promise.resolve();

  const pending = git(
    repositoryPath,
    ["fetch", "--quiet", "--prune", "origin"],
    AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  ).then(
    () => undefined,
    () => undefined,
  );

  originFetches.set(repositoryPath, { at: previous?.at ?? 0, pending });
  void pending.then(() => originFetches.set(repositoryPath, { at: Date.now() }));

  return pending;
}

function listBranches(repositoryPath: string, signal: AbortSignal, fetch = false) {
  return Effect.gen(function* () {
    if (fetch) yield* Effect.promise(() => fetchOrigin(repositoryPath, signal));

    const listed = yield* attempt(() =>
      git(
        repositoryPath,
        ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"],
        signal,
      ),
    );

    const current = yield* attempt(() => git(repositoryPath, ["branch", "--show-current"], signal));
    const branches = [
      ...new Set(
        listed
          .split("\n")
          .map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, ""))
          .filter((branch) => branch && branch !== "HEAD"),
      ),
    ].sort();

    const defaultBranch = yield* gitDefaultBranch(repositoryPath, branches, signal);
    const checkedOut = yield* worktreeBranches(repositoryPath, signal).pipe(
      Effect.map((owners) => owners.map((owner) => owner.branch)),
      Effect.orElseSucceed(() => []),
    );

    return { current: current || null, defaultBranch, branches, checkedOut };
  });
}

export function repositoryBranches(
  repositoryPath: string,
  signal: AbortSignal,
  { local = false }: { local?: boolean } = {},
): Promise<{
  current: string | null;
  defaultBranch: string | null;
  branches: string[];
  checkedOut: string[];
}> {
  return runPromise(
    listBranches(repositoryPath, signal, !local).pipe(
      Effect.mapError(
        () =>
          new RepositoryError(
            "Couldn't list this Repository's branches. Check its path and Git installation.",
            "repository",
          ),
      ),
    ),
  );
}

export function projectBaseBranch(
  repository: Repository,
  signal: AbortSignal,
): Promise<string | null> {
  if (repository.baseBranch !== null) return Promise.resolve(repository.baseBranch);

  return runPromise(
    listBranches(repository.repositoryPath, signal).pipe(
      Effect.map(({ defaultBranch }) => defaultBranch),
      Effect.orElseSucceed(() => null),
    ),
  );
}

export function freeMissionBranch(
  repositoryPaths: readonly string[],
  branch: string,
  signal: AbortSignal,
): Promise<string> {
  return runPromise(
    Effect.gen(function* () {
      const taken = new Set<string>();

      for (const repositoryPath of repositoryPaths) {
        const listed = yield* attempt(() =>
          git(
            repositoryPath,
            ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"],
            signal,
          ),
        ).pipe(Effect.orElseSucceed(() => ""));

        for (const ref of listed.split("\n")) {
          const name = ref.replace(/^refs\/heads\//, "").replace(/^refs\/remotes\/[^/]+\//, "");

          if (name && !name.startsWith("refs/")) taken.add(name);
        }
      }

      const clashes = (candidate: string) =>
        [...taken].some(
          (name) =>
            name === candidate ||
            name.startsWith(`${candidate}/`) ||
            candidate.startsWith(`${name}/`),
        );

      for (let suffix = 1; suffix <= 100; suffix++) {
        const candidate = suffix === 1 ? branch : `${branch}-${suffix}`;

        if (!clashes(candidate)) return candidate;
      }

      return branch;
    }),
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

function latestBase(repositoryPath: string, base: string, signal: AbortSignal) {
  const resolve = (ref: string) =>
    attempt(() =>
      git(repositoryPath, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], signal),
    );

  return Effect.gen(function* () {
    const configured = yield* attempt(() =>
      git(repositoryPath, ["config", "--get", `branch.${base}.remote`], signal),
    ).pipe(Effect.orElseSucceed(() => ""));

    const remote = configured && configured !== "." ? configured : "origin";
    const tracking = `refs/remotes/${remote}/${base}`;

    yield* attempt(() =>
      git(
        repositoryPath,
        ["fetch", "--quiet", "--no-tags", remote, `+refs/heads/${base}:${tracking}`],
        signal,
      ),
    ).pipe(Effect.ignore);

    const local = yield* resolve(`refs/heads/${base}`).pipe(Effect.result);
    const upstream = yield* resolve(tracking).pipe(Effect.result);

    if (Result.isFailure(upstream)) return yield* resolve(`refs/heads/${base}`);
    if (Result.isFailure(local)) return upstream.success;

    const localContainsUpstream = yield* attempt(() =>
      git(repositoryPath, ["merge-base", "--is-ancestor", upstream.success, local.success], signal),
    ).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );

    return localContainsUpstream ? local.success : upstream.success;
  });
}

export type BranchChoice = { kind: "base" | "existing"; branch: string };

export type WorktreeSource =
  | { kind: "new"; branch: string; base: string | null }
  | { kind: "existing"; branch: string };

function worktreeBranches(repositoryPath: string, signal: AbortSignal) {
  return attempt(() => git(repositoryPath, ["worktree", "list", "--porcelain", "-z"], signal)).pipe(
    Effect.map((listed) => {
      const owners: { branch: string; path: string }[] = [];
      let path: string | null = null;

      for (const line of listed.split("\0")) {
        if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
        else if (line.startsWith("branch refs/heads/") && path !== null)
          owners.push({ branch: line.slice("branch refs/heads/".length), path });
      }

      return owners;
    }),
  );
}

function checkedOutAt(repositoryPath: string, branch: string, signal: AbortSignal) {
  return worktreeBranches(repositoryPath, signal).pipe(
    Effect.map((owners) => owners.find((owner) => owner.branch === branch)?.path ?? null),
  );
}

function checkedOutMessage(branch: string, owner: string) {
  return `Branch "${branch}" is already checked out at ${owner}. Start the thread with "Existing checkout" there, or switch that checkout to another branch.`;
}

export function assertBranchAvailable(
  repositoryPath: string,
  branch: string,
  signal: AbortSignal,
): Promise<void> {
  return runPromise(
    checkedOutAt(repositoryPath, branch, signal).pipe(
      Effect.orElseSucceed(() => null),
      Effect.flatMap((owner) =>
        owner === null
          ? Effect.void
          : Effect.fail(new RepositoryError(checkedOutMessage(branch, owner), "branch")),
      ),
    ),
  );
}

// SAFETY: only fast-forwards, compared under Git's ref lock, so local commits are never dropped.
function existingHead(repositoryPath: string, branch: string, signal: AbortSignal) {
  const resolve = (ref: string) =>
    attempt(() =>
      git(repositoryPath, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], signal),
    ).pipe(Effect.option);

  const tracking = `refs/remotes/origin/${branch}`;

  return Effect.gen(function* () {
    yield* attempt(() =>
      git(
        repositoryPath,
        ["fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${branch}:${tracking}`],
        signal,
      ),
    ).pipe(Effect.ignore);

    const local = yield* resolve(`refs/heads/${branch}`);
    const upstream = yield* resolve(tracking);

    if (Option.isNone(local))
      return Option.isSome(upstream)
        ? { head: upstream.value, local: false, upstream: true }
        : null;

    if (Option.isNone(upstream) || upstream.value === local.value)
      return { head: local.value, local: true, upstream: Option.isSome(upstream) };

    const behind = yield* attempt(() =>
      git(repositoryPath, ["merge-base", "--is-ancestor", local.value, upstream.value], signal),
    ).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );

    if (!behind) return { head: local.value, local: true, upstream: true };

    const forwarded = yield* attempt(() =>
      git(
        repositoryPath,
        [
          "update-ref",
          "--no-deref",
          "-m",
          "chef: fast-forward to origin",
          `refs/heads/${branch}`,
          upstream.value,
          local.value,
        ],
        signal,
      ),
    ).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );

    return { head: forwarded ? upstream.value : local.value, local: true, upstream: true };
  });
}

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
            source.kind === "new" ? "Enter a valid new Git branch name." : "Choose a Git branch.",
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
          base === null ? resolve("HEAD") : latestBase(repository.repositoryPath, base, signal)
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

            if (worktrees.split("\0").includes(`worktree ${workspacePath}`))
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

          return yield* Effect.fail(
            new RepositoryError(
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

        yield* active;
        yield* attempt(() => save(workspace));

        return workspace;
      }).pipe(Effect.tapCause(() => release));
    }),
  );
}
