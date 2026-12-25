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

test("the Claude bridge installs from npm, toggles across restarts, skips restricted runs and streams a turn through a scripted claude", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-pi-bridge-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "pi-claude-bridge.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/pi-claude-bridge.ts", import.meta.url)),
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
            env: {
              ...process.env,
              CHEF_TEST_BRIDGE: fileURLToPath(
                new URL(
                  "../../../node_modules/chef-catalog/extensions/chef-claude-bridge",
                  import.meta.url,
                ),
              ),
            },
          });

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 100_000);
