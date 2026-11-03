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

test("an OMP account is added once, reports its own models and runs and resumes a thread on a chosen model over ACP", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-acp-accounts-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "acp-accounts.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/acp-accounts.ts", import.meta.url)),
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

          const { stdout } = await execute(
            "node",
            [outfile, fileURLToPath(new URL("./fixtures/fake-acp-agent.mjs", import.meta.url))],
            {
              timeout: 60_000,
              maxBuffer: 1024 * 1024,
            },
          );

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 70_000);
