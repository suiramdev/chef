/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("stopping the daemon aborts a draft generation that still waits on the model", async () => {
  await runNodeDaemonFixture("generation-shutdown");
}, 90_000);
