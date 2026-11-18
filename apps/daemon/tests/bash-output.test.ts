/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { shortenOutput } from "../src/engines/pi/bash-output";

const lines = (count: number, line: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => line(index));

const bunRun = [
  "bun test v1.4.2 (744846f84)",
  "",
  "tests/shelf.test.ts:",
  ...lines(40, (index) => `(pass) stocks shelf ${index} [0.11ms]`),
  "",
  "tests/jar.test.ts:",
  ...lines(20, (index) => `(pass) labels jar ${index}`),
  "error: expect(received).toBe(expected)",
  "",
  "Expected: 3",
  "Received: 2",
  "",
  "(fail) weighs flour [0.68ms]",
  "",
  " 60 pass",
  " 1 fail",
  "Ran 61 tests across 2 files. [15.00ms]",
  "",
].join("\n");

describe("bash output shortening", () => {
  test("a failing bun test run keeps its failure and summary, not its passing tests", () => {
    expect(shortenOutput("cd packages/pantry && bun test 2>&1", bunRun, 1)?.text).toBe(
      [
        "bun test v1.4.2 (744846f84)",
        "",
        "tests/jar.test.ts:",
        "error: expect(received).toBe(expected)",
        "",
        "Expected: 3",
        "Received: 2",
        "",
        "(fail) weighs flour [0.68ms]",
        "",
        " 60 pass",
        " 1 fail",
        "Ran 61 tests across 2 files. [15.00ms]",
      ].join("\n"),
    );
  });

  test("an install drops redrawn progress and folds repeated warnings and package lists", () => {
    const install = [
      ...lines(30, (index) => `Progress: resolved ${index}, reused ${index}, downloaded 0\r`),
      ...lines(12, (index) => `npm warn deprecated jar-lid@${index}.0.0: no longer supported`),
      "Packages: +25",
      "+++++++++++++++++++++++++",
      ...lines(25, (index) => `+ pantry-shelf-${index}@1.0.${index}`),
      "Done in 2.1s",
    ].join("\n");

    expect(shortenOutput("pnpm install", install, 0)?.text).toBe(
      [
        ...lines(3, (index) => `npm warn deprecated jar-lid@${index}.0.0: no longer supported`),
        "[… 9 more deprecation warnings]",
        "Packages: +25",
        ...lines(10, (index) => `+ pantry-shelf-${index}@1.0.${index}`),
        "[… 15 more package lines]",
        "Done in 2.1s",
      ].join("\n"),
    );
  });

  test("git status drops its hints and folds a long file list", () => {
    const status = [
      "On branch main",
      "Untracked files:",
      '  (use "git add <file>..." to include in what will be committed)',
      ...lines(60, (index) => `\tpantry/jar-${index}.txt`),
      "",
      'nothing added to commit but untracked files present (use "git add" to track)',
    ].join("\n");

    expect(shortenOutput("git -C pantry status", status, 0)?.text).toBe(
      [
        "On branch main",
        "Untracked files:",
        ...lines(40, (index) => `\tpantry/jar-${index}.txt`),
        "[… 20 more files]",
        "",
        'nothing added to commit but untracked files present (use "git add" to track)',
      ].join("\n"),
    );
  });

  test("output the agent shaped, chained, unknown or short is left as it is", () => {
    for (const command of [
      "bun test | tail -20",
      "bun test && git status",
      "bun test > results.txt",
      "bun test $(cat files)",
      "bun run build",
      "make test",
    ])
      expect(shortenOutput(command, bunRun, 1)).toBeUndefined();

    expect(shortenOutput("bun test", bunRun.slice(0, 900), 0)).toBeUndefined();
  });

  test("a failure whose every line is progress keeps its full output", () => {
    const progress = lines(60, (index) => `Progress: resolved ${index}, reused ${index}`).join(
      "\n",
    );

    expect(shortenOutput("pnpm install", progress, 1)).toBeUndefined();
    expect(shortenOutput("pnpm install", progress, 0)?.text).toBe(
      "(nothing left after removing progress lines)",
    );
  });
});
