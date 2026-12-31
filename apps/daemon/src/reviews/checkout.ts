import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";

import type { ForgeItemDetail, ForgeItemFile } from "@chef/domain";
import { Effect } from "effect";

import { baseRef } from "../forge/local-branch";
import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { git, gitText, maxStatusBytes } from "../workspaces/git";
import { changedFiles } from "./changed-files";

const networkTimeout = 120_000;
const localTimeout = 30_000;
const instructionLimit = 30 * 1024;
const instructionNames: ReadonlySet<string> = new Set(["AGENTS.md", "CLAUDE.md"]);

export interface ReviewCheckout {
  readonly directory: string;
  readonly path: string;
  readonly diff: string;
  readonly diffPath: string;
  readonly files: ReadonlySet<string>;
  readonly changes: ReadonlyArray<ForgeItemFile>;
  readonly instructions: ReadonlyArray<{ readonly path: string; readonly text: string }>;
}

export type ReviewedPullRequest = NonNullable<ForgeItemDetail["pullRequest"]>;

const entries = (output: Buffer): string[] => output.toString("utf8").split("\0").filter(Boolean);

const tracked = async (path: string, commit: string, signal: AbortSignal) =>
  entries(
    await git(
      path,
      ["ls-tree", "-r", "--name-only", "--full-tree", "-z", commit],
      signal,
      maxStatusBytes,
      localTimeout,
    ),
  );

function parentDirectories(paths: ReadonlyArray<string>): ReadonlySet<string> {
  const directories = new Set(["."]);

  for (const path of paths) {
    let directory = posix.dirname(path);

    while (!directories.has(directory)) {
      directories.add(directory);
      directory = posix.dirname(directory);
    }
  }

  return directories;
}

async function baseInstructions(
  repositoryPath: string,
  base: string,
  changed: ReadonlyArray<string>,
  signal: AbortSignal,
): Promise<ReviewCheckout["instructions"]> {
  const directories = parentDirectories(changed);
  const found: { path: string; text: string }[] = [];
  let left = instructionLimit;

  for (const path of await tracked(repositoryPath, base, signal)) {
    if (!instructionNames.has(posix.basename(path)) || !directories.has(posix.dirname(path)))
      continue;

    const shown = await gitText(repositoryPath, ["show", `${base}:${path}`], signal);
    const text = shown.slice(0, left);

    if (!text) continue;
    left -= text.length;
    found.push({ path, text });
  }

  return found;
}

export async function openReviewCheckout(
  repositoryPath: string,
  reviewDirectory: string,
  { provider, number }: Pick<ForgeItemDetail, "provider" | "number">,
  { headCommit, baseBranch }: Pick<ReviewedPullRequest, "headCommit" | "baseBranch">,
  signal: AbortSignal,
): Promise<ReviewCheckout> {
  const head = provider === "gitlab" ? `merge-requests/${number}` : `pull/${number}`;

  await runPromise(
    attempt(() =>
      git(
        repositoryPath,
        ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", `refs/${head}/head`],
        signal,
        maxStatusBytes,
        networkTimeout,
      ),
    ).pipe(
      Effect.mapError(
        () =>
          new RepositoryError(
            "Couldn't fetch this change from the origin remote. Check your Git access, then try again.",
            "repository",
          ),
      ),
    ),
  );

  const fetched = await gitText(
    repositoryPath,
    ["rev-parse", "--verify", "--quiet", `${headCommit}^{commit}`],
    signal,
  );

  if (!fetched)
    throw new RepositoryError("The change moved while the review was starting. Start it again.");

  const base = await baseRef(repositoryPath, baseBranch, signal);

  await mkdir(reviewDirectory, { recursive: true, mode: 0o700 });
  const directory = await realpath(reviewDirectory);
  const path = join(directory, "checkout");

  await git(
    repositoryPath,
    ["worktree", "add", "--quiet", "--detach", "--no-checkout", path, headCommit],
    signal,
    maxStatusBytes,
    networkTimeout,
  );

  await git(
    path,
    ["-c", "core.symlinks=false", "read-tree", "--reset", "-u", headCommit],
    signal,
    maxStatusBytes,
    networkTimeout,
  );

  const diffWith = (...options: string[]) =>
    git(
      repositoryPath,
      [
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "-M",
        ...options,
        `${base}...${headCommit}`,
      ],
      signal,
      maxStatusBytes,
      localTimeout,
    );

  const diff = (await diffWith()).toString("utf8");
  const changes = changedFiles(diff, entries(await diffWith("--name-status", "-z")));
  const changed = changes.map((file) => file.path);
  const diffPath = join(directory, "change.diff");

  await writeFile(diffPath, diff, { mode: 0o600 });

  return {
    directory,
    path,
    diff,
    diffPath,
    files: new Set([...(await tracked(repositoryPath, headCommit, signal)), ...changed]),
    changes,
    instructions: await baseInstructions(repositoryPath, base, changed, signal),
  };
}

export async function removeReviewCheckout(
  repositoryPath: string,
  reviewDirectory: string,
): Promise<void> {
  const signal = AbortSignal.timeout(networkTimeout);

  await rm(reviewDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await gitText(repositoryPath, ["worktree", "prune"], signal);
}
