/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("deleting a mission removes its worktree, thread and rows", async () => {
  await runNodeDaemonFixture("delete-mission");
}, 90_000);
