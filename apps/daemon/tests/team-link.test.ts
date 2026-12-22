/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("a linked server admits only valid tokens of its team, and members reach nothing on it", async () => {
  await runNodeDaemonFixture("team-link");
}, 90_000);
