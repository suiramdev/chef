/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Repository } from "@chef/domain";

import { withFreeBranch, withWorktree } from "../src/missions/worktrees";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function git(directory: string, ...args: string[]) {
  return execFileSync("git", ["-C", directory, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Chef",
      GIT_AUTHOR_EMAIL: "chef@example.com",
      GIT_COMMITTER_NAME: "Chef",
      GIT_COMMITTER_EMAIL: "chef@example.com",
    },
  }).trim();
}

function commit(directory: string, message: string) {
  writeFileSync(join(directory, "file.txt"), `${message}\n`);
  git(directory, "add", "file.txt");
  git(directory, "-c", "commit.gpgsign=false", "commit", "-q", "-m", message);

  return git(directory, "rev-parse", "HEAD");
}

function checkoutWithLocalMainBehindOrigin() {
  const root = mkdtempSync(join(tmpdir(), "chef-worktree-base-"));
  directories.push(root);
  const origin = join(root, "origin.git");
  const checkout = join(root, "checkout");
  const upstream = join(root, "upstream");

  git(root, "init", "-q", "--bare", "-b", "main", origin);
  git(root, "clone", "-q", origin, checkout);
  git(checkout, "symbolic-ref", "HEAD", "refs/heads/main");
  const stale = commit(checkout, "first");
  git(checkout, "push", "-q", "origin", "main");

  git(root, "clone", "-q", origin, upstream);
  const latest = commit(upstream, "second");
  git(upstream, "push", "-q", "origin", "main");

  const repository: Repository = {
    id: randomUUID(),
    name: "checkout",
    repositoryPath: checkout,
    remoteUrl: null,
    provider: null,
    owner: null,
    avatarUrl: null,
    baseBranch: "main",
  };

  return { root, checkout, repository, stale, latest };
}

function create(repository: Repository, root: string, branch: string) {
  return withWorktree(
    repository,
    { kind: "new", branch, base: "main" },
    join(root, "worktrees", branch),
    async () => {},
    new AbortController().signal,
  );
}

test("new worktree starts from the fetched remote tip, not a stale local base", async () => {
  const { root, checkout, repository, stale, latest } = checkoutWithLocalMainBehindOrigin();

  const workspace = await create(repository, root, "feature");

  expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(latest);
  expect(git(checkout, "rev-parse", "refs/heads/main")).toBe(stale);
});

test("new worktree keeps unpushed commits when local base is ahead of the remote", async () => {
  const { root, checkout, repository, latest } = checkoutWithLocalMainBehindOrigin();
  git(checkout, "pull", "-q", "--ff-only");
  const ahead = commit(checkout, "local only");

  const workspace = await create(repository, root, "feature");

  expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(ahead);
  expect(git(workspace.workspacePath, "merge-base", "--is-ancestor", latest, "HEAD")).toBe("");
});

test("new worktree falls back to the local base when the remote is unreachable", async () => {
  const { root, checkout, repository, stale } = checkoutWithLocalMainBehindOrigin();
  git(checkout, "remote", "set-url", "origin", join(root, "missing.git"));
  git(checkout, "update-ref", "-d", "refs/remotes/origin/main");

  const workspace = await create(repository, root, "feature");

  expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(stale);
});

function open(repository: Repository, root: string, branch: string) {
  return withWorktree(
    repository,
    { kind: "existing", branch },
    join(root, "worktrees", `existing-${branch}`),
    async () => {},
    new AbortController().signal,
  );
}

test("existing branch opens in a worktree with its own commits and survives cleanup", async () => {
  const { root, checkout, repository } = checkoutWithLocalMainBehindOrigin();
  git(checkout, "checkout", "-q", "-b", "failing");
  const tip = commit(checkout, "broken");
  git(checkout, "checkout", "-q", "main");

  const workspace = await open(repository, root, "failing");

  expect(workspace.branch).toBe("failing");
  expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(tip);
  expect(git(workspace.workspacePath, "branch", "--show-current")).toBe("failing");

  git(checkout, "worktree", "remove", "--force", workspace.workspacePath);

  expect(git(checkout, "rev-parse", "refs/heads/failing")).toBe(tip);
});

test("existing branch only on origin becomes a local tracking branch", async () => {
  const { root, checkout, repository } = checkoutWithLocalMainBehindOrigin();
  const teammate = join(root, "teammate");
  git(root, "clone", "-q", join(root, "origin.git"), teammate);
  git(teammate, "checkout", "-q", "-b", "review-me");
  const tip = commit(teammate, "please review");
  git(teammate, "push", "-q", "origin", "review-me");

  const workspace = await open(repository, root, "review-me");

  expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(tip);
  expect(git(checkout, "rev-parse", "--abbrev-ref", "review-me@{upstream}")).toBe(
    "origin/review-me",
  );
});

test("existing local branch fast-forwards to origin but keeps diverged local work", async () => {
  const { root, checkout, repository } = checkoutWithLocalMainBehindOrigin();
  git(checkout, "pull", "-q", "--ff-only");
  git(checkout, "branch", "-q", "behind");
  git(checkout, "branch", "-q", "diverged");
  const upstream = join(root, "upstream");
  git(upstream, "pull", "-q", "--ff-only");
  git(upstream, "checkout", "-q", "-b", "behind");
  const ahead = commit(upstream, "remote progress");
  git(upstream, "push", "-q", "origin", "behind", `${ahead}:refs/heads/diverged`);
  git(checkout, "checkout", "-q", "diverged");
  const local = commit(checkout, "local only");
  git(checkout, "checkout", "-q", "main");

  const forwarded = await open(repository, root, "behind");
  const kept = await open(repository, root, "diverged");

  expect(git(forwarded.workspacePath, "rev-parse", "HEAD")).toBe(ahead);
  expect(git(kept.workspacePath, "rev-parse", "HEAD")).toBe(local);
});

test("existing branch already checked out elsewhere is refused without side effects", async () => {
  const { root, checkout, repository } = checkoutWithLocalMainBehindOrigin();

  await expect(open(repository, root, "main")).rejects.toThrow(/already checked out at/);
  expect(git(checkout, "branch", "--show-current")).toBe("main");
  expect(git(checkout, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
});

test("missions started together on one branch name each get their own branch and worktree", async () => {
  const { root, checkout, repository } = checkoutWithLocalMainBehindOrigin();
  const signal = new AbortController().signal;
  const chosen = Promise.withResolvers<void>();
  const created: string[] = [];
  let waiting = 3;

  await Promise.all(
    ["first", "second", "third"].map((mission) =>
      withFreeBranch(
        [checkout],
        "fix/shared",
        async (branch) => {
          if (--waiting === 0) chosen.resolve();
          await chosen.promise;

          const workspace = await withWorktree(
            repository,
            { kind: "new", branch, base: "main" },
            join(root, "worktrees", mission),
            async () => {},
            signal,
          );

          created.push(git(workspace.workspacePath, "branch", "--show-current"));
        },
        signal,
      ),
    ),
  );

  expect(created.toSorted()).toEqual(["fix/shared", "fix/shared-2", "fix/shared-3"]);
});

test("a taken branch in a later repository rolls back the earlier ones before trying the next name", async () => {
  const first = checkoutWithLocalMainBehindOrigin();
  const second = checkoutWithLocalMainBehindOrigin();
  const signal = new AbortController().signal;
  const directory = join(first.root, "worktrees", "mission");
  const tried: string[] = [];

  const add = (repository: Repository, branch: string, save: () => Promise<void>) =>
    withWorktree(repository, { kind: "new", branch, base: "main" }, directory, save, signal);

  await withFreeBranch(
    [first.checkout, second.checkout],
    "fix/shared",
    async (branch) => {
      tried.push(branch);

      await add(first.repository, branch, async () => {
        if (tried.length === 1) git(second.checkout, "branch", branch, second.stale);
        await add(second.repository, branch, async () => {});
      });
    },
    signal,
  );

  expect(tried).toEqual(["fix/shared", "fix/shared-2"]);
  expect(git(first.checkout, "branch", "--list", "fix/shared")).toBe("");
  expect(git(second.checkout, "rev-parse", "fix/shared")).toBe(second.stale);
  expect(git(first.checkout, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(
    2,
  );
});
