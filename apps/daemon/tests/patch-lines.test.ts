/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  linesBetween,
  linesOutside,
  linesPatch,
  movedLines,
  patchLines,
} from "@chef/domain/patch-lines";

import { changedFiles } from "../src/reviews/changed-files";

const patch = [
  "@@ -10,5 +10,6 @@ export function initialTheme() {",
  " a",
  "-old",
  "+new",
  "+more",
  " b",
  "-gone",
  " c",
  "@@ -40,1 +41,2 @@",
  " d",
  "+late",
].join("\n");

const lines = patchLines(patch);

const text = (shown: ReturnType<typeof linesBetween> | undefined) =>
  shown?.map((line) => line.text);

test("a range keeps the lines it replaces and the ones removed right after it", () => {
  expect(text(linesBetween(lines, 11, 12))).toEqual(["-old", "+new", "+more"]);
  expect(text(linesBetween(lines, 13, 13))).toEqual([" b", "-gone"]);
  expect(text(linesBetween(lines, 10, 10))).toEqual([" a"]);
});

test("an excerpt is a patch with its own line numbers", () => {
  const shown = linesBetween(lines, 11, 42);

  expect(linesPatch(shown)).toBe(
    ["@@ -11,4 +11,4 @@", "-old", "+new", "+more", " b", "-gone", " c", "@@ -40,1 +41,2 @@"]
      .concat([" d", "+late"])
      .join("\n"),
  );

  expect(patchLines(linesPatch(shown))).toEqual([...shown]);
});

test("a section is found again after its lines moved, and lost once they change", () => {
  const wanted = linesBetween(lines, 10, 13);
  const later = patchLines(patch.replace("-10,5 +10,6", "-10,5 +30,6"));

  expect(movedLines(later, wanted)?.map(({ newNumber }) => newNumber)).toEqual([
    30, 31, 31, 32, 33, 34,
  ]);

  expect(movedLines(patchLines(patch.replace("+more", "+less")), wanted)).toBeUndefined();
});

test("what no section covers is listed", () => {
  expect(text(linesOutside(lines, linesBetween(lines, 11, 12)))).toEqual(["-gone", "+late"]);
});

test("each file of a diff gets its own patch, with odd names and no content changes", () => {
  const diff = [
    'diff --git "a/caf\\303\\251.ts" "b/caf\\303\\251.ts"',
    "--- a",
    "+++ b",
    "@@ -1 +1 @@",
    "-diff --git a",
    "+two",
    "diff --git a/old.ts b/new.ts",
    "similarity index 100%",
    "diff --git a/logo.png b/logo.png",
    "Binary files differ",
    "",
  ].join("\n");

  expect(changedFiles(diff, ["M", "café.ts", "R100", "old.ts", "new.ts", "A", "logo.png"])).toEqual(
    [
      {
        path: "café.ts",
        originalPath: null,
        status: "modified",
        additions: 1,
        deletions: 1,
        patch: "@@ -1 +1 @@\n-diff --git a\n+two",
      },
      {
        path: "new.ts",
        originalPath: "old.ts",
        status: "renamed",
        additions: 0,
        deletions: 0,
        patch: null,
      },
      {
        path: "logo.png",
        originalPath: null,
        status: "added",
        additions: 0,
        deletions: 0,
        patch: null,
      },
    ],
  );
});
