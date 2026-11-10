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

const runFixture = async (mode: "pi" | "claude-only" | "fresh") => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-claude-removal-migration-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "claude-removal-migration.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/claude-removal-migration.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@napi-rs/keyring",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await execute("node", [outfile, mode], {
            timeout: 60_000,
            maxBuffer: 1024 * 1024,
          });

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
};

test(
  "a version 12 database with a Pi account moves its Claude Missions, bots and rephrase settings onto that account and drops Claude",
  () => runFixture("pi"),
  70_000,
);

test(
  "a version 11 Claude-only database gains one Pi account that takes over its Claude Missions and bots",
  () => runFixture("claude-only"),
  70_000,
);

test(
  "a fresh database starts with exactly one Pi account and no Claude account",
  () => runFixture("fresh"),
  70_000,
);
