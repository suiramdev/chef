/// <reference types="bun-types" />

import { test } from "bun:test";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/errors";

test("prompts sent during a run queue in order, pause on stop and steer engines that can take them", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-prompt-queue-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "prompt-queue.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/prompt-queue.ts", import.meta.url)),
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

          const executables = [];

          for (const name of ["claude", "codex", "pi"]) {
            const executable = path.join(directory, "bin", name);
            await mkdir(path.dirname(executable), { recursive: true });
            await copyFile(
              fileURLToPath(new URL(`./fixtures/controlled-${name}.mjs`, import.meta.url)),
              executable,
            );

            await chmod(executable, 0o700);
            executables.push(executable);
          }

          const { stdout } = await execute("node", [outfile, ...executables], {
            timeout: 90_000,
            maxBuffer: 1024 * 1024,
          });

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 100_000);
