/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

import { runNodeFixture } from "./node-fixture";

test("Chef checks MCP servers, signs in to them, and keeps their secrets sealed", async () => {
  expect(
    await runNodeFixture(
      "mcp-servers",
      fileURLToPath(new URL("./fixtures/mcp-echo-server.mjs", import.meta.url)),
    ),
  ).toEqual({ mcp: "connected" });
}, 70_000);
