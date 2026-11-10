/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";

const execute = promisify(execFile);

// SAFETY: the daemon's SQLite driver and Pi run under Node; the fixture is bundled with the Pi SDK and pi-mcp external, so Pi's MCP extension and Chef's transports share one pi-mcp, as in the packaged daemon.
const runFixture = (fixture: string, args: readonly string[] = []) =>
  runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-pi-mcp-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "fixture.mjs");

          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@anthropic-ai/claude-agent-sdk",
            "--external",
            "@napi-rs/keyring",
            "--external",
            "@earendil-works/pi-coding-agent",
            "--external",
            "@earendil-works/pi-ai",
            "--external",
            "@earendil-works/pi-mcp",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await execute("node", [outfile, ...args], {
            timeout: 120_000,
            maxBuffer: 4 * 1024 * 1024,
          });

          process.stdout.write(stdout);

          return JSON.parse(stdout.trim().split("\n").at(-1) ?? "");
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

test("a Chef-managed stdio MCP server reaches Pi threads through approvals, bot scopes, restricted runs and sealed secrets, and stops with each session", async () => {
  expect(
    await runFixture("pi-mcp.ts", [
      fileURLToPath(new URL("./fixtures/mcp-echo-server.mjs", import.meta.url)),
    ]),
  ).toEqual({
    allowed: true,
    denied: expect.stringMatching(/denied/i),
    kitchenCalls: 2,
    botTools: ["mcp__kitchen__echo"],
    reopened: true,
    restricted: true,
  });
}, 150_000);

test("an HTTP MCP server signs in with OAuth through Pi, keeps its tokens sealed in SQLite, and signs out", async () => {
  expect(await runFixture("pi-mcp-oauth.ts")).toEqual({
    signedIn: true,
    status: "connected",
    sessionTools: ["mcp__remote__whoami"],
    signedOut: "sign-in-required",
  });
}, 150_000);
