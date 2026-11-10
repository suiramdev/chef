import type { Repository } from "@chef/domain";
import { Effect, Option, Result } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { git } from "./git";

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

export function latestBase(repositoryPath: string, base: string, signal: AbortSignal) {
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

export function checkedOutAt(repositoryPath: string, branch: string, signal: AbortSignal) {
  return worktreeBranches(repositoryPath, signal).pipe(
    Effect.map((owners) => owners.find((owner) => owner.branch === branch)?.path ?? null),
  );
}

export function checkedOutMessage(branch: string, owner: string) {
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
export function existingHead(repositoryPath: string, branch: string, signal: AbortSignal) {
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
