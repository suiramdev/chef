/// <reference types="bun-types" />

import { test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/errors";

// Native SQLite stays in Node; its fixture compiler does not share Bun.test state.
test("native usage limits remain sequenced and durable across all actual conversation phases", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-native-limits-node-"))),
      (directory) =>
        attempt(async () => {
          const entrypoint = fileURLToPath(new URL("./fixtures/claude-limits.ts", import.meta.url));
          const outfile = path.join(directory, "claude-limits.mjs");
          await execute(process.execPath, [
            "build",
            entrypoint,
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@anthropic-ai/claude-agent-sdk",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await execute(
            "node",
            [
              outfile,
              fileURLToPath(new URL("../../desktop/tests/fixtures/claude.mjs", import.meta.url)),
            ],
            { timeout: 30_000, maxBuffer: 1024 * 1024 },
          );

          process.stdout.write(stdout);
        }),
      (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
    ),
  );
}, 40_000);
