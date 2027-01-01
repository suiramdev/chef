/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("Chef plug-ins install from a folder, stay out of Chef, keep their state, and only serve their own files", async () => {
  await runNodeDaemonFixture("plugins");
}, 90_000);
