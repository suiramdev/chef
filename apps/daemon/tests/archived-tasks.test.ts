/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("bulk restore and delete touch only the given archived tasks", async () => {
  await runNodeDaemonFixture("archived-tasks");
}, 90_000);
