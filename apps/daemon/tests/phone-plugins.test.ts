/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("a paired phone starts missions through overrides, turns a plug-in off and on, and every client hears of each change once", async () => {
  await runNodeDaemonFixture("phone-plugins");
}, 90_000);
