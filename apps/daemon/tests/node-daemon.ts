import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";
import { externalFlags, onlyExternal } from "./node-externals";

const execute = promisify(execFile);

export function runNodeDaemonFixture(fixture: string): Promise<void> {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), `chef-${fixture}-node-`))),
      (directory) =>
        attempt(async () => {
          const daemon = path.join(directory, "daemon.js");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("../src/index.ts", import.meta.url)),
            "--target=node",
            `--outfile=${daemon}`,
            ...externalFlags(),
          ]);

          const outfile = path.join(directory, `${fixture}.mjs`);
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL(`./fixtures/${fixture}.ts`, import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            ...onlyExternal("ws", "better-sqlite3"),
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          await symlink(
            fileURLToPath(new URL("../../../marketplace", import.meta.url)),
            path.join(directory, "marketplace"),
            "dir",
          );

          const { stdout } = await execute("node", [outfile, daemon], {
            timeout: 60_000,
            maxBuffer: 1024 * 1024,
            env: {
              ...process.env,
              CHEF_TEST_MARKETPLACE: fileURLToPath(
                new URL("../../../node_modules/chef-catalog/marketplace", import.meta.url),
              ),
            },
          });

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}
