/// <reference types="bun-types" />

import { test } from "bun:test";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect, Exit, Option } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "../src/errors";

const binary = "/Applications/ChatGPT.app/Contents/Resources/codex";
const execute = promisify(execFile);
const node = Bun.which("node");
let missingPrerequisite = process.platform !== "darwin" || node === null;

if (!missingPrerequisite) {
  for (const executable of [binary, "/usr/bin/sandbox-exec", "/usr/bin/git"]) {
    const available = await runPromise(
      attempt(() => access(executable, constants.X_OK)).pipe(
        noneOnErrorCode("ENOENT"),
        noneOnErrorCode("EACCES"),
        Effect.map(Option.flatten),
      ),
    );

    if (Option.isNone(available)) missingPrerequisite = true;
  }
}

// Only an absent host prerequisite skips this real-native proof. A native
// incompatibility, permission/profile failure, missing hook, or RPC timeout FAILS.
// No OAuth/account/model authorization or authenticated AI is exercised.
test.skipIf(missingPrerequisite)(
  "official native Codex excludes approved repository hooks on production start and genuine cold resume",
  async () => {
    let producerStarted = false;

    await runPromise(
      Effect.acquireUseRelease(
        attempt(() => mkdtemp("/tmp/chef-codex-native-guard-node-")),
        (ownedDirectory) =>
          attempt(async () => {
            const directory = await realpath(ownedDirectory);
            const nativeRoot = await realpath(await mkdtemp(path.join(directory, "native-")));
            const nodeHome = path.join(directory, "node-home");
            await mkdir(nodeHome, { mode: 0o700 });
            const environment = {
              PATH: "/usr/bin:/bin",
              HOME: nodeHome,
              TMPDIR: `${path.join(nativeRoot, "tmp")}/`,
            };

            const entrypoint = fileURLToPath(
              new URL("./fixtures/codex-native-proof.ts", import.meta.url),
            );

            const outfile = path.join(directory, "codex-native-proof.mjs");
            // Existing repository convention: separate Bun CLI compilation, never
            // in-process Bun.build shared with the test runner; native execution is Node.
            await execute(
              process.execPath,
              [
                "build",
                entrypoint,
                "--target=node",
                "--format=esm",
                `--outfile=${outfile}`,
                "--external",
                "better-sqlite3",
                "--external",
                "@anthropic-ai/claude-agent-sdk",
              ],
              {
                env: { ...environment, TMPDIR: directory },
                cwd: directory,
                timeout: 30_000,
                maxBuffer: 1024 * 1024,
              },
            );

            await symlink(
              fileURLToPath(new URL("../../../node_modules", import.meta.url)),
              path.join(directory, "node_modules"),
              "dir",
            );

            // The fixture's own 450-second matrix deadline aborts and awaits owned
            // native children before this enclosing deadline. Only owned summary text
            // crosses this boundary; native JSONL audits never reach the test log.
            producerStarted = true;
            const { stdout } = await execute(node!, [outfile, nativeRoot], {
              env: environment,
              cwd: directory,
              timeout: 500_000,
              killSignal: "SIGTERM",
              maxBuffer: 1024 * 1024,
            });

            process.stdout.write(stdout);
          }),
        (directory, exit) =>
          attempt(async () => {
            // A failed fixture may still own native children. Its explicit settlement
            // marker is required before the enclosing build tree can be removed.
            if (producerStarted) await access(path.join(directory, "native-children-closed"));
            await rm(directory, { recursive: true, force: true });
          }).pipe(
            Effect.catchAll((error) =>
              Exit.isFailure(exit)
                ? Effect.sync(() => {
                    process.stderr.write(
                      "Owned native proof build cleanup also failed; preserving primary failure.\n",
                    );
                  })
                : Effect.die(error),
            ),
          ),
      ),
    );
  },
  540_000,
);
