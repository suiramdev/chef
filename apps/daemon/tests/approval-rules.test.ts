/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect } from "effect";

import { attempt, runPromise } from "../src/shared/errors";
import { rememberableApproval } from "../src/threads/approvals/rules";

test("always-allowed requests stay remembered per Repository while unsafe or unmatched requests still ask", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-approval-rules-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "approval-rules.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/approval-rules.ts", import.meta.url)),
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

test("agent configuration directories are never rememberable", async () => {
  await runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-approval-agents-")))),
      (directory) =>
        attempt(async () => {
          const workspace = path.join(directory, "repo");
          await mkdir(path.join(workspace, "src"), { recursive: true });

          const scope = {
            cwd: workspace,
            workspaces: [
              { repositoryId: "repo", repositoryName: "Repo", workspacePath: workspace },
            ],
          };

          const edit = (file: string) =>
            rememberableApproval(scope, { kind: "file-edit", path: path.join(workspace, file) });

          expect(await edit("src/stock.ts")).not.toBeNull();
          expect(await edit(".claude/settings.json")).toBeNull();
          expect(await edit(".codex/config.toml")).toBeNull();
          expect(await edit("src/.codex/hooks.json")).toBeNull();
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
});
