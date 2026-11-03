import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Response } from "@chef/protocol";
import { Effect } from "effect";

import { withDaemon } from "./daemon-client";

const environment: NodeJS.ProcessEnv = { ...process.env };

delete environment.CHEF_DAEMON_MANAGED;

function git(...args: ReadonlyArray<string>): void {
  execFileSync("git", ["-c", "user.name=Chef", "-c", "user.email=chef@example.invalid", ...args], {
    stdio: "ignore",
  });
}

function snapshotOf(response: Response) {
  assert.ok(response.type === "snapshot", JSON.stringify(response));

  return response.snapshot;
}

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-archived-")))),
    (dataDir) =>
      Effect.gen(function* () {
        const repository = path.join(dataDir, "repository");
        yield* Effect.promise(async () => {
          await mkdir(repository, { recursive: true });
          await writeFile(path.join(repository, "README.md"), "Archived\n");
        });

        git("-C", repository, "init", "-q", "-b", "main");
        git("-C", repository, "add", ".");
        git("-C", repository, "commit", "-q", "-m", "Initial commit");

        const project = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const created = yield* admin.request({
              type: "create-project",
              name: "Archived",
              sources: [{ type: "local", path: repository }],
            });

            assert.ok(created.type === "project-created", JSON.stringify(created));
            const repositoryId = created.snapshot.projects.find(
              (item) => item.id === created.projectId,
            )?.repositories[0]?.id;

            assert.ok(repositoryId);
            admin.close();

            return { projectId: created.projectId, repositoryId };
          }),
        );

        const worktreeThread = (branch: string) => {
          const id = randomUUID();

          return {
            id,
            branch: `feature/${branch}`,
            workspacePath: path.join(dataDir, "worktrees", id, "repository"),
          };
        };

        const threads = {
          Restored: worktreeThread("restored"),
          Deleted: worktreeThread("deleted"),
          Untouched: worktreeThread("untouched"),
          Active: worktreeThread("active"),
          Running: worktreeThread("running"),
        };

        const names = ["Restored", "Deleted", "Untouched", "Active", "Running"] as const;
        const database = new DatabaseSync(path.join(dataDir, "chef.sqlite"));

        for (const name of names) {
          const thread = threads[name];
          yield* Effect.promise(() =>
            mkdir(path.dirname(thread.workspacePath), { recursive: true }),
          );

          git("-C", repository, "worktree", "add", "-q", "-b", thread.branch, thread.workspacePath);
          database
            .prepare(
              "INSERT INTO threads (id, project_id, name, mode, harness_id) VALUES (?, ?, ?, ?, NULL)",
            )
            .run(thread.id, project.projectId, name, "worktree");

          database
            .prepare(
              "INSERT INTO thread_workspaces (thread_id, project_id, repository_id, branch, workspace_path) VALUES (?, ?, ?, ?, ?)",
            )
            .run(
              thread.id,
              project.projectId,
              project.repositoryId,
              thread.branch,
              thread.workspacePath,
            );
        }

        database.close();

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const opened = yield* admin.request({
              type: "open-terminal",
              threadId: threads.Running.id,
              cols: 80,
              rows: 24,
            });

            assert.ok(opened.type === "terminal-opened", JSON.stringify(opened));

            for (const name of ["Restored", "Deleted", "Untouched", "Running"] as const)
              snapshotOf(
                yield* admin.request({
                  type: "set-thread-archived",
                  threadId: threads[name].id,
                  archived: true,
                }),
              );

            const unknown = randomUUID();
            const restored = snapshotOf(
              yield* admin.request({
                type: "restore-archived-threads",
                threadIds: [threads.Restored.id, threads.Active.id, unknown],
              }),
            );

            const archivedAt = (snapshot: typeof restored, name: (typeof names)[number]) =>
              snapshot.threads.find((thread) => thread.id === threads[name].id)?.archivedAt;

            assert.equal(archivedAt(restored, "Restored"), null);
            assert.equal(archivedAt(restored, "Active"), null);
            assert.notEqual(archivedAt(restored, "Deleted"), null);
            assert.notEqual(archivedAt(restored, "Untouched"), null);
            assert.notEqual(archivedAt(restored, "Running"), null);

            const deleted = snapshotOf(
              yield* admin.request({
                type: "delete-archived-threads",
                threadIds: [
                  threads.Deleted.id,
                  threads.Restored.id,
                  threads.Active.id,
                  threads.Running.id,
                  unknown,
                ],
              }),
            );

            assert.deepEqual(
              deleted.threads.map((thread) => thread.name).sort(),
              ["Active", "Restored", "Untouched"],
              "the archived threads that were asked for are deleted, the running one after it stops",
            );

            assert.deepEqual(deleted.sessions, [], "the running terminal is stopped and removed");
            assert.equal(existsSync(threads.Deleted.workspacePath), false);
            assert.equal(existsSync(threads.Running.workspacePath), false);

            for (const name of ["Restored", "Untouched", "Active"] as const)
              assert.ok(existsSync(threads[name].workspacePath), `${name} keeps its worktree`);

            admin.close();
          }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("Bulk restore and delete touched only the archived threads they were given.");
