/// <reference types="bun-types" />

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { checkReleases } from "./check.mjs";

const notes = "![Alt](thumbnail.png)\n\nWhat it brings.\n\n- **Do this.** Like so.\n";
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-releases-"));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

function png(width: number, height: number, seed = 0) {
  const file = Buffer.alloc(32, seed);

  Buffer.from("89504e470d0a1a0a", "hex").copy(file);
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);

  return file;
}

async function release(version: string, files: Record<string, string | Buffer>) {
  await mkdir(path.join(directory, version));

  for (const [name, contents] of Object.entries(files))
    await writeFile(path.join(directory, version, name), contents);
}

describe("checkReleases", () => {
  test("accepts a release with its thumbnail and notes", async () => {
    await release("0.3.0", { "notes.md": notes, "thumbnail.png": png(1600, 900) });

    expect(await checkReleases(directory, "0.3.0")).toEqual([]);
    expect(await checkReleases(directory)).toEqual([]);
  });

  test("refuses a version nobody prepared", async () => {
    expect(await checkReleases(directory, "0.3.0")).toEqual([
      "releases/0.3.0: thumbnail.png is missing",
      "releases/0.3.0: notes.md is missing",
    ]);
  });

  test("refuses a thumbnail of another size or copied from another release", async () => {
    await release("0.1.0", { "notes.md": notes, "thumbnail.png": png(1600, 900) });
    await release("0.2.0", { "notes.md": notes, "thumbnail.png": png(1600, 900) });
    await release("0.3.0", { "notes.md": notes, "thumbnail.png": png(800, 450, 1) });

    const problems = await checkReleases(directory);

    expect(problems).toHaveLength(2);
    expect(problems.join()).toContain("is the same picture as releases/");
    expect(problems.join()).toContain("releases/0.3.0: thumbnail.png is 800 × 450");
  });

  test.each([
    ["no thumbnail", "What it brings.\n\n- Do this.", "must start with"],
    ["no alt text", notes.replace("Alt", ""), "must start with"],
    ["no summary", "![Alt](thumbnail.png)\n\n- Do this.", "must say what"],
    ["no list", "![Alt](thumbnail.png)\n\nWhat it brings.", "must list"],
    ["a leftover", `${notes}\nTODO`, "TODO"],
    ["commit titles", `${notes}- feat(desktop): add a thing`, "commit titles"],
  ])("refuses notes with %s", async (_name, contents, problem) => {
    await release("0.3.0", { "notes.md": contents, "thumbnail.png": png(1600, 900) });

    expect((await checkReleases(directory, "0.3.0")).join()).toContain(problem);
  });
});
