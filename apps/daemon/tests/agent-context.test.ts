/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { carryTranscript } from "../src/engines/adapter/history";
import {
  contextFingerprint,
  projectInstructions,
  skillInstructions,
} from "../src/engines/adapter/instructions";
import { quotaWindows, reachedWindow, resetTime } from "../src/engines/adapter/usage";

let directory: string;

beforeEach(async () => {
  directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-agent-context-")));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

async function file(name: string, text: string, modified = 1_000) {
  const target = path.join(directory, name);

  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text);
  await utimes(target, modified, modified);

  return target;
}

const sources = () => ["one", "two", "missing"].map((name) => path.join(directory, name));

test("A conversation continues on another account from its newest transcript", async () => {
  await file("one/-pantry/abc.jsonl", "older", 1_000);
  await file("two/-pantry/abc.jsonl", "newer", 2_000);
  await file("two/-pantry/other.jsonl", "another conversation", 3_000);
  await file("target/-pantry/abc.jsonl", "stale", 500);

  const target = path.join(directory, "target");

  await carryTranscript("abc", sources(), target);

  expect(await readFile(path.join(target, "-pantry/abc.jsonl"), "utf8")).toBe("newer");
});

test("A Codex transcript keeps its dated folder in an account's new profile", async () => {
  await file("one/2026/01/02/rollout-2026-01-02-abc.jsonl", "soup");
  await carryTranscript("abc", sources(), path.join(directory, "fresh"));

  expect(
    await readFile(path.join(directory, "fresh/2026/01/02/rollout-2026-01-02-abc.jsonl"), "utf8"),
  ).toBe("soup");
});

test("A transcript that is already the newest stays, and a missing one changes nothing", async () => {
  await file("one/-pantry/abc.jsonl", "older", 1_000);

  const target = path.join(directory, "target");
  const kept = await file("target/-pantry/abc.jsonl", "newest", 2_000);

  await carryTranscript("abc", sources(), target);
  await carryTranscript("unknown", sources(), target);

  expect(await readFile(kept, "utf8")).toBe("newest");
});

test("Each agent gets only the project instructions it doesn't read itself", async () => {
  await mkdir(path.join(directory, ".git"));
  await file("AGENTS.md", "root rules for agents");
  await file("menu/AGENTS.md", "menu rules for agents");
  await file("menu/CLAUDE.md", "menu rules for Claude");
  await file("menu/soup/CLAUDE.md", "soup rules for Claude");

  const cwd = path.join(directory, "menu", "soup");

  const claude = await projectInstructions("CLAUDE.md", cwd);
  const codex = await projectInstructions("AGENTS.md", cwd);

  expect(claude).toBe(
    `<project_instructions path="${path.join(directory, "AGENTS.md")}">\nroot rules for agents\n</project_instructions>`,
  );

  expect(codex).toBe(
    `<project_instructions path="${path.join(cwd, "CLAUDE.md")}">\nsoup rules for Claude\n</project_instructions>`,
  );

  expect(await projectInstructions("both", cwd)).toBe("");
});

test("Changed project instructions change the fingerprint", async () => {
  await mkdir(path.join(directory, ".git"));
  await file("AGENTS.md", "salt");

  const before = await contextFingerprint(directory);

  expect(await contextFingerprint(directory)).toBe(before);

  await file("AGENTS.md", "pepper");

  expect(await contextFingerprint(directory)).not.toBe(before);
});

test("An agent is told about its own skills and the shared ones it may use", () => {
  const own = path.join("/chef", "bots", "cook", "skills");

  const skills = [
    { name: "plate", description: "Plate <soup> & bread", directory: path.join(own, "plate") },
    { name: "bake", description: "Bake", directory: "/home/.agents/skills/bake" },
    { name: "brew", description: "Brew", directory: `${own}-old/brew` },
  ];

  const named = (scope: Parameters<typeof skillInstructions>[1]) =>
    [...skillInstructions(skills, scope, own).matchAll(/<name>(\w+)<\/name>/g)].map(
      ([, name]) => name,
    );

  expect(named(undefined)).toEqual(["plate", "bake", "brew"]);
  expect(named({ type: "all" })).toEqual(["plate", "bake", "brew"]);
  expect(named({ type: "selected", names: ["bake"] })).toEqual(["plate", "bake"]);
  expect(named({ type: "none" })).toEqual(["plate"]);
  expect(skillInstructions(skills, { type: "none" }, undefined)).toBe("");

  const text = skillInstructions(skills, { type: "none" }, own);

  expect(text).toContain("Plate &lt;soup&gt; &amp; bread");
  expect(text).toContain(`<location>${path.join(own, "plate", "SKILL.md")}</location>`);
});

const later = Date.now() + 60 * 60_000;

const pools = (meters: Parameters<typeof quotaWindows>[0][number]["meters"]) =>
  quotaWindows([{ poolId: "plan", label: "Plan", state: "available", meters }]);

test("A plan's limits become usage windows", () => {
  expect(
    pools([
      {
        meterId: "five_hour",
        label: "Session",
        usedPercent: 41.6,
        status: "ok",
        resetsAt: new Date(later).toISOString(),
      },
      { meterId: "weekly_opus", label: "Weekly Opus", status: "exceeded" },
      { meterId: "odd", usedPercent: 10, status: "unheard-of", resetsAt: "soon" },
    ]),
  ).toEqual([
    { label: "Session", usedPercent: 42, resetsAt: later, status: "allowed" },
    {
      label: "Weekly Opus",
      usedPercent: null,
      resetsAt: null,
      status: "reached",
      modelFamily: "opus",
    },
    { label: "Plan", usedPercent: 10, resetsAt: null },
  ]);
});

test("A reached limit only stops the models it covers", () => {
  const windows = pools([
    { meterId: "opus", label: "Weekly Opus", status: "exceeded" },
    { meterId: "week", label: "Weekly", usedPercent: 90, status: "warning" },
  ]);

  expect(reachedWindow(windows, "claude/opus")?.label).toBe("Weekly Opus");
  expect(reachedWindow(windows, "claude/sonnet")).toBeUndefined();
  expect(
    reachedWindow([{ label: "Session", usedPercent: 100, resetsAt: 1_000 }], "claude/opus"),
  ).toBeUndefined();
});

test("A reset on another day names the day", () => {
  const now = new Date(2026, 0, 5, 9, 0).getTime();

  expect(resetTime(new Date(2026, 0, 5, 14, 30).getTime(), now)).toBe("14:30");
  expect(resetTime(new Date(2026, 0, 8, 14, 30).getTime(), now)).toMatch(/Thursday.*14:30/);
});
