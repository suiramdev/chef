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

test("two consecutive messages in a thread send the same system prompt and tools, so the provider's prompt cache keeps hitting", async () => {
  const report = await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-request-prefix-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "request-prefix.mjs");

          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/request-prefix.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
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

          const { stdout } = await execute(
            "node",
            [outfile, fileURLToPath(new URL("./fixtures/mcp-echo-server.mjs", import.meta.url))],
            { timeout: 90_000, maxBuffer: 4 * 1024 * 1024 },
          );

          process.stdout.write(stdout);

          return JSON.parse(stdout.trim().split("\n").at(-1) ?? "");
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

  expect(report).toEqual({ leadingSystemMessage: [], appended: [] });
}, 120_000);
