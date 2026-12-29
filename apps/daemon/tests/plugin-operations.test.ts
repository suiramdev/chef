/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("overrides change, refuse and follow an archive, a message, a commit and a pull request, from the desktop and from a phone", async () => {
  await runNodeDaemonFixture("plugin-operations");
}, 90_000);
