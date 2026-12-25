/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("the Marketplace comes from the hosted catalog, follows it without a restart and keeps the last good copy", async () => {
  await runNodeDaemonFixture("hosted-marketplace");
}, 90_000);
