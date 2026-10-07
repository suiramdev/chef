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

// The manager owns a real Node SQLite database; only the native JSONL executable is controlled.
test("default Codex account reports the selected native provider and preserves native login routing", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-codex-account-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "codex-account-status.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/codex-account-status.ts", import.meta.url)),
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
            [outfile, fileURLToPath(new URL("./fixtures/controlled-codex.mjs", import.meta.url))],
            { timeout: 60_000, maxBuffer: 1024 * 1024 },
          );

          process.stdout.write(stdout);
        }),
      (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
    ),
  );
}, 90_000);
