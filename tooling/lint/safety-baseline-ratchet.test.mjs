import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { raisedEntries } from "./safety-baseline-ratchet.mjs";

test("a raised count fails", () => {
  expect(raisedEntries({ "a.ts": 2 }, { "a.ts": 1 })).toEqual([{ file: "a.ts", old: 1, new: 2 }]);
});

test("a new entry fails", () => {
  expect(raisedEntries({ "a.ts": 1 }, {})).toEqual([{ file: "a.ts", old: 0, new: 1 }]);
});

test("lowered and removed entries pass", () => {
  expect(raisedEntries({ "a.ts": 1 }, { "a.ts": 2, "b.ts": 3 })).toEqual([]);
});

test("a rename keeping the same count passes", () => {
  expect(raisedEntries({ "new.ts": 2 }, { "old.ts": 2 }, { "new.ts": "old.ts" })).toEqual([]);
});

test("a rename raising the count fails", () => {
  expect(raisedEntries({ "new.ts": 3 }, { "old.ts": 2 }, { "new.ts": "old.ts" })).toEqual([
    { file: "new.ts", old: 2, new: 3 },
  ]);
});

const script = path.join(import.meta.dirname, "safety-baseline-ratchet.mjs");
const BASELINE = "tooling/lint/safety-comments-baseline.json";

const writeBaseline = (repo, value) => {
  mkdirSync(path.join(repo, "tooling/lint"), { recursive: true });
  writeFileSync(path.join(repo, BASELINE), `${JSON.stringify(value, null, 2)}\n`);
};

const setupRepo = (base, { shallow = false } = {}) => {
  const directory = mkdtempSync(path.join(tmpdir(), "safety-ratchet-"));
  const origin = path.join(directory, "origin.git");
  const work = path.join(directory, "work");
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "ignore" });

  execFileSync("git", ["init", "--bare", "-b", "main", origin], { stdio: "ignore" });
  execFileSync("git", ["clone", origin, work], { stdio: "ignore" });
  git(work, "config", "user.email", "t@example.com");
  git(work, "config", "user.name", "Test");

  if (base) writeBaseline(work, base);
  git(work, "add", "-A");
  git(work, "commit", "--allow-empty", "-m", "base");
  git(work, "push", "-u", "origin", "main");
  git(work, "checkout", "-b", "feature");

  if (shallow) {
    const shallowWork = path.join(directory, "shallow");
    const url = `file://${origin}`;

    execFileSync("git", ["clone", "--depth", "1", url, shallowWork], { stdio: "ignore" });
    git(shallowWork, "config", "user.email", "t@example.com");
    git(shallowWork, "config", "user.name", "Test");
    git(shallowWork, "checkout", "-b", "feature");

    return { directory, work: shallowWork };
  }

  return { directory, work };
};

const run = (work) =>
  spawnSync("node", [script], {
    cwd: work,
    encoding: "utf8",
    env: { ...process.env, GITHUB_BASE_REF: "main" },
  });

test("raising a baseline entry fails with the ratchet message", () => {
  const { directory, work } = setupRepo({ "a.ts": 1 });

  try {
    writeBaseline(work, { "a.ts": 2 });

    const result = run(work);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("The SAFETY baseline may only go down");
    expect(result.stderr).toContain("a.ts: 1 -> 2");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("lowering a baseline entry passes", () => {
  const { directory, work } = setupRepo({ "a.ts": 2 });

  try {
    writeBaseline(work, { "a.ts": 1 });

    expect(run(work).status).toBe(0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a base branch without a baseline passes", () => {
  const { directory, work } = setupRepo(null);

  try {
    writeBaseline(work, { "a.ts": 1 });

    const result = run(work);

    expect(result.status).toBe(0);
    expect(result.stderr).toContain("the base branch has no baseline yet");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a shallow clone deepens itself and still catches a raise", () => {
  const { directory, work } = setupRepo({ "a.ts": 1 }, { shallow: true });

  try {
    writeBaseline(work, { "a.ts": 2 });

    const result = run(work);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("a.ts: 1 -> 2");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
