/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("a plug-in's daemon part overrides operations and functions, answers calls, keeps its data and reloads", async () => {
  await runNodeDaemonFixture("daemon-plugins");
}, 90_000);

test("two starts that don't finish lead to a start without daemon parts", async () => {
  await runNodeDaemonFixture("daemon-plugin-starts");
}, 90_000);
