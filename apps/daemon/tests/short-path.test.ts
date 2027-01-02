/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("a daemon started with the short PATH macOS gives apps opened from Finder finds the CLIs in the usual install folders and those the login shell adds", async () => {
  await runNodeDaemonFixture("short-path");
}, 90_000);
