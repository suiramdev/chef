/// <reference types="bun-types" />

import { test } from "bun:test";

import { runNodeDaemonFixture } from "./node-daemon";

test("bulk restore and delete touch only the given archived threads", async () => {
  await runNodeDaemonFixture("archived-threads");
}, 90_000);
