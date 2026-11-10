/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { repositoryBranches } from "../src/missions/branches";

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

function pushBranch(directory: string, branch: string) {
  git(directory, "checkout", "-q", "-b", branch);
  writeFileSync(join(directory, `${branch}.txt`), `${branch}\n`);
  git(directory, "add", `${branch}.txt`);
  git(directory, "-c", "commit.gpgsign=false", "commit", "-q", "-m", branch);
  git(directory, "push", "-q", "origin", branch);
}

function checkoutWithTeammate() {
  const root = mkdtempSync(join(tmpdir(), "chef-repository-branches-"));
  directories.push(root);
  const origin = join(root, "origin.git");
  const checkout = join(root, "checkout");
  const teammate = join(root, "teammate");

  git(root, "init", "-q", "--bare", "-b", "main", origin);
  git(root, "clone", "-q", origin, checkout);
  git(checkout, "symbolic-ref", "HEAD", "refs/heads/main");
  writeFileSync(join(checkout, "README.md"), "Engine\n");
  git(checkout, "add", "README.md");
  git(checkout, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "first");
  git(checkout, "push", "-q", "origin", "main");
  git(root, "clone", "-q", origin, teammate);

  return { checkout, teammate };
}

test("a local listing answers from refs on disk without fetching origin", async () => {
  const { checkout, teammate } = checkoutWithTeammate();
  pushBranch(teammate, "remote-only");

  const local = await repositoryBranches(checkout, new AbortController().signal, { local: true });

  expect(local.branches).toEqual(["main"]);
  expect(git(checkout, "for-each-ref", "refs/remotes/origin/remote-only")).toBe("");
});

test("listings fetch origin once, then reuse that fetch for a minute", async () => {
  const { checkout, teammate } = checkoutWithTeammate();
  const signal = new AbortController().signal;
  pushBranch(teammate, "first-push");

  const [fetched, concurrent] = await Promise.all([
    repositoryBranches(checkout, signal),
    repositoryBranches(checkout, signal),
  ]);

  expect(fetched.branches).toEqual(["first-push", "main"]);
  expect(concurrent.branches).toEqual(["first-push", "main"]);

  pushBranch(teammate, "second-push");
  const reused = await repositoryBranches(checkout, signal);

  expect(reused.branches).toEqual(["first-push", "main"]);
});
