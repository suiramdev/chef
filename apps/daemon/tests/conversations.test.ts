/// <reference types="bun-types" />

import { test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";
import { externalFlags } from "./node-externals";

test("agents hand off work as conversations that run in threads of their own, one editor at a time, survive Stop and restarts, and report back to their creator", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-conversations-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "conversations.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/conversations.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            ...externalFlags(),
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await execute("node", [outfile], {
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
