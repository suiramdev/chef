/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";

test("the seeded Pi account runs in the daemon without a pi binary: status, models and a titled thread in ask mode, and refuses runs once disabled", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-pi-account-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "pi-account.mjs");
          // SAFETY: the Pi SDK stays external; bundled, it can't find its own package and reports version 0.0.0.
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/pi-account.ts", import.meta.url)),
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

          expect(JSON.parse(stdout.trim().split("\n").at(-1) ?? "")).toMatchObject({
            status: "ready",
            models: 2,
            reply: "Hi from Pi.",
          });
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 70_000);
