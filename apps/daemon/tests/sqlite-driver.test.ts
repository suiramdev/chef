/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";

test("the daemon stores data through better-sqlite3 and never imports node:sqlite", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-sqlite-driver-node-"))),
      (directory) =>
        attempt(async () => {
          const daemon = path.join(directory, "daemon.js");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("../src/index.ts", import.meta.url)),
            "--target=node",
            `--outfile=${daemon}`,
            "--external",
            "better-sqlite3",
            "--external",
            "node-pty",
            "--external",
            "@napi-rs/keyring",
            "--external",
            "@earendil-works/pi-coding-agent",
          ]);

          const outfile = path.join(directory, "sqlite-driver.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/sqlite-driver.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
          ]);

          for (const bundle of [daemon, outfile])
            expect(await readFile(bundle, "utf8")).not.toMatch(/["']node:sqlite["']/);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout, stderr } = await execute("node", [outfile], {
            timeout: 30_000,
            maxBuffer: 1024 * 1024,
          });

          expect(stderr).not.toContain("ExperimentalWarning");

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 60_000);
