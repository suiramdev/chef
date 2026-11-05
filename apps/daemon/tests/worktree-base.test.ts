/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Repository } from "@chef/domain";

import { withWorktree } from "../src/missions";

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
    branch,
    "main",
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
