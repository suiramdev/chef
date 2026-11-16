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

test("a Mission outside any Project starts, continues without Repository context and survives the version 18 migration and Project deletion", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-missions-without-project-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "missions-without-project.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/missions-without-project.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@napi-rs/keyring",
            "--external",
            "@earendil-works/pi-coding-agent",
            "--external",
            "@earendil-works/pi-ai",
            "--external",
            "@earendil-works/pi-mcp",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await execute("node", [outfile], {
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
