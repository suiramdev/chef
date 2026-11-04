/// <reference types="bun-types" />

import { test } from "bun:test";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/errors";

test("RunService completes a run in order, rejects a second reserve on a busy Mission and cancels a run", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-run-service-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "run-service.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/run-service.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@anthropic-ai/claude-agent-sdk",
            "--external",
            "@napi-rs/keyring",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const executable = path.join(directory, "claude");
          await copyFile(
            fileURLToPath(new URL("./fixtures/controlled-claude.mjs", import.meta.url)),
            executable,
          );

          await chmod(executable, 0o700);
          const { stdout } = await execute("node", [outfile, executable], {
            timeout: 60_000,
            maxBuffer: 1024 * 1024,
          });

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 70_000);
