/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { compareWorkspace } from "../src/workspaces/changes";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function repository() {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "chef-compare-")));

  directories.push(directory);

  const git = (...args: string[]) =>
    execFileSync("git", ["-C", directory, ...args], {
      stdio: "ignore",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Chef",
        GIT_AUTHOR_EMAIL: "chef@example.com",
        GIT_COMMITTER_NAME: "Chef",
        GIT_COMMITTER_EMAIL: "chef@example.com",
      },
    });

  const commit = (file: string, text: string) => {
    writeFileSync(join(directory, file), text);
    git("add", file);
    git("-c", "commit.gpgsign=false", "commit", "-q", "-m", file);
  };

  git("init", "-q", "-b", "main");
  commit("menu.txt", "soup\nbread\n");
  git("switch", "-q", "-c", "mission");

  return {
    directory,
    git,
    commit,
    compare: (base: string | null) =>
      compareWorkspace(
        { repositoryId: randomUUID(), branch: "mission", workspacePath: directory },
        base,
        new AbortController().signal,
      ),
  };
}

test("counts committed, uncommitted and untracked work since the branch left its base, and none of the base's later commits", async () => {
  const { directory, git, commit, compare } = repository();

  expect(await compare("main")).toEqual({ changedFiles: 0, additions: 0, deletions: 0 });

  git("switch", "-q", "main");
  commit("later.txt", "one\ntwo\nthree\n");
  git("switch", "-q", "mission");
  commit("menu.txt", "soup\n");
  commit("dessert.txt", "cake\n");
  writeFileSync(join(directory, "dessert.txt"), "cake\npie\n");
  writeFileSync(join(directory, "notes.txt"), "salt\npepper");

  expect(await compare("main")).toEqual({ changedFiles: 3, additions: 4, deletions: 1 });
});

test("refuses to compare a branch whose base is unknown instead of reporting zero", async () => {
  const { compare } = repository();

  await expect(compare("missing")).rejects.toThrow("base branch");
  await expect(compare(null)).rejects.toThrow("base branch");
});
