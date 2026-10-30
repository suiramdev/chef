/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("deleting a thread removes its worktree, conversation and rows", async () => {
  await runNodeDaemonFixture("delete-thread");
}, 90_000);
