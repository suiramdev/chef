/// <reference types="bun-types" />

import { test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect, Exit } from "effect";

import { attempt, runPromise } from "../src/errors";

// Compile in a separate Bun CLI; the production SQLite client runs only in real Node.
test("default Codex conversations preserve native continuation, private approvals and stopped replay", async () => {
  const execute = promisify(execFile);
  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-codex-conversations-node-"))),
      (directory) =>
        attempt(async () => {
          const entrypoint = fileURLToPath(
            new URL("./fixtures/codex-conversations.ts", import.meta.url),
          );

          const outfile = path.join(directory, "codex-conversations.mjs");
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
            [outfile, fileURLToPath(new URL("./fixtures/controlled-codex.mjs", import.meta.url))],
            { timeout: 90_000, maxBuffer: 1024 * 1024 },
          );

          process.stdout.write(stdout);
        }),
      (directory, useExit) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(
          Effect.catchAllCause((cause) =>
            Exit.isFailure(useExit) ? Effect.void : Effect.failCause(cause),
          ),
          Effect.orDie,
        ),
    ),
  );
}, 100_000);
