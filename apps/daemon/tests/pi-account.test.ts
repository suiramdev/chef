/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/errors";

test("a Pi account reports status, models and usage and runs an auto thread through the daemon", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-pi-account-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "pi-account.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/pi-account.ts", import.meta.url)),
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

          const executable = path.join(directory, "pi");
          await copyFile(
            fileURLToPath(new URL("./fixtures/controlled-pi.mjs", import.meta.url)),
            executable,
          );

          await chmod(executable, 0o700);
          const { stdout } = await execute("node", [outfile, executable], {
            timeout: 60_000,
            maxBuffer: 1024 * 1024,
          });

          process.stdout.write(stdout);

          expect(JSON.parse(stdout.trim().split("\n").at(-1) ?? "")).toMatchObject({
            status: "ready",
            models: 2,
            failures: 1,
          });
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 70_000);
