/// <reference types="bun-types" />

import { test } from "bun:test";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";
import { externalFlags } from "./node-externals";

test("an AI review checks a pull request in its own checkout, keeps its findings and publishes only what the user sends", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-ai-reviews-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "ai-reviews.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/ai-reviews.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            ...externalFlags(),
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "junction",
          );

          const bin = path.join(directory, "bin");
          const gh = path.join(bin, "gh");

          await mkdir(bin);
          await copyFile(fileURLToPath(new URL("./fixtures/fake-gh.mjs", import.meta.url)), gh);
          await chmod(gh, 0o755);

          const { stdout } = await execute("node", [outfile], {
            timeout: 120_000,
            maxBuffer: 1024 * 1024,
            env: {
              ...process.env,
              PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
              FAKE_GH_LOG: path.join(directory, "gh.log"),
              FAKE_GH_ROUTES: path.join(directory, "routes.json"),
            },
          });

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 130_000);
