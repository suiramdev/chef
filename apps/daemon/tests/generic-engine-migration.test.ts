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

const runFixture = async (mode: "fresh" | "migrated") => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-generic-engine-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "generic-engine-migration.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/generic-engine-migration.ts", import.meta.url)),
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
  "a fresh database stores engine accounts without a harness CHECK and resume tokens as JSON",
  () => runFixture("fresh"),
  70_000,
);

test(
  "a version 5 database rebuilds its accounts to the fresh shape and its Claude Mission resumes in Pi sessions",
  () => runFixture("migrated"),
  70_000,
);
