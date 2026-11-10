import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";

const execute = promisify(execFile);

const externals = [
  "--external",
  "better-sqlite3",
  "--external",
  "node-pty",
  "--external",
  "@napi-rs/keyring",
  "--external",
  "@earendil-works/pi-coding-agent",
  "--external",
  "@earendil-works/pi-mcp",
];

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
            ...externals,
          ]);

          const outfile = path.join(directory, `${fixture}.mjs`);
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL(`./fixtures/${fixture}.ts`, import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "ws",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await execute("node", [outfile, daemon], {
            timeout: 60_000,
            maxBuffer: 1024 * 1024,
          });

          process.stdout.write(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}
