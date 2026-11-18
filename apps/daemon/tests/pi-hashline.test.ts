/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as sdk from "@earendil-works/pi-coding-agent";

import {
  anchor,
  type HashlineEdit,
  hashlineEditTool,
  hashlineReadTool,
} from "../src/engines/pi/hashline";
import type { PiTool } from "../src/engines/pi/sdk";

interface EditParams {
  readonly path: string;
  readonly edits?: readonly HashlineEdit[];
}

const call = async (tool: PiTool, params: EditParams) => {
  // SAFETY: neither tool reads the extension context, so an empty one stands in for it.
  const context = {} as Parameters<PiTool["execute"]>[4];
  const result = await tool.execute("call", params, undefined, undefined, context);
  const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("");

  return { text, isError: result.isError === true };
};

const fixture = async (content: string) => {
  const cwd = await mkdtemp(join(tmpdir(), "chef-hashline-"));
  await writeFile(join(cwd, "a.ts"), content);

  return { cwd, read: hashlineReadTool(sdk, cwd), edit: hashlineEditTool(sdk, cwd) };
};

test("read tags each line with an anchor that edit accepts", async () => {
  const { cwd, read, edit } = await fixture("one\r\ntwo\r\nthree\r\n");
  const shown = await call(read, { path: "a.ts" });

  expect(shown.text.split("\n")[1]).toBe(`${anchor(2, "two")}:two\r`);

  const edited = await call(edit, {
    path: "a.ts",
    edits: [
      { op: "replace", start: anchor(2, "two"), lines: ["TWO", "2"] },
      { op: "insert_after", start: "0", lines: ["zero"] },
    ],
  });

  expect(edited.isError).toBe(false);
  expect(await readFile(join(cwd, "a.ts"), "utf8")).toBe("zero\r\none\r\nTWO\r\n2\r\nthree\r\n");
});

test("a stale anchor rejects the whole call and shows the current lines", async () => {
  const { cwd, edit } = await fixture("a\nb\nc\n");
  const edited = await call(edit, {
    path: "a.ts",
    edits: [
      { op: "replace", start: anchor(1, "a"), lines: ["A"] },
      { op: "replace", start: anchor(2, "old b"), lines: ["B"] },
    ],
  });

  expect(edited.isError).toBe(true);
  expect(edited.text).toContain(`${anchor(2, "b")}:b`);
  expect(await readFile(join(cwd, "a.ts"), "utf8")).toBe("a\nb\nc\n");
});

test("overlapping ranges are rejected", async () => {
  const { edit } = await fixture("a\nb\nc\n");
  const edited = await call(edit, {
    path: "a.ts",
    edits: [
      { op: "replace", start: anchor(1, "a"), end: anchor(2, "b"), lines: [] },
      { op: "replace", start: anchor(2, "b"), lines: ["x"] },
    ],
  });

  expect(edited.isError).toBe(true);
});
