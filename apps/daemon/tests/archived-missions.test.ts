/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("bulk restore and delete touch only the given archived missions", async () => {
  await runNodeDaemonFixture("archived-missions");
}, 90_000);
