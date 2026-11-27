/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("navigation writes reply with an ack and publish only real changes", async () => {
  await runNodeDaemonFixture("navigation-writes");
}, 90_000);
