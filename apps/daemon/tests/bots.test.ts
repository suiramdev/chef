/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("bots are hired, patched, reordered, archived and kept across restarts", async () => {
  await runNodeDaemonFixture("bots");
}, 90_000);

test("bot defaults, titles and names follow Brigade's rules across restarts", async () => {
  await runNodeDaemonFixture("bot-rules");
}, 90_000);
