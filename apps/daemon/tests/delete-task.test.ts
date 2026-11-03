/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("deleting a task removes its worktree, thread and rows", async () => {
  await runNodeDaemonFixture("delete-task");
}, 90_000);
