import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Response } from "@chef/protocol";
import { Effect, Schedule } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";

const environment = { ...process.env };

delete environment.CHEF_DAEMON_MANAGED;

function git(...args: ReadonlyArray<string>): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Chef", "-c", "user.email=chef@example.invalid", ...args],
    { encoding: "utf8" },
  );
}

const exists = (target: string) =>
  access(target).then(
    () => true,
    () => false,
  );

const rejected = (response: Response, message: string) => {
  assert.ok(response.type === "error", JSON.stringify(response));
  assert.ok(response.message.includes(message), response.message);
};

const snapshotOf = (client: DaemonClient) =>
  client.request({ type: "snapshot" }).pipe(
    Effect.map((response) => {
      assert.ok(response.type === "snapshot", JSON.stringify(response));

      return response.snapshot;
    }),
  );

const eventually = (description: string, check: () => Effect.Effect<boolean, Error>) =>
  check().pipe(
    Effect.flatMap((done) =>
      done ? Effect.void : Effect.fail(new Error(`Still waiting: ${description}`)),
    ),
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }),
  );

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-delete-task-")))),
    (dataDir) =>
      Effect.gen(function* () {
        const repository = path.join(dataDir, "repository");
        yield* Effect.promise(async () => {
          await mkdir(repository, { recursive: true });
          await writeFile(path.join(repository, "README.md"), "Delete\n");
        });

        git("-C", repository, "init", "-q", "-b", "main");
        git("-C", repository, "add", ".");
        git("-C", repository, "commit", "-q", "-m", "Initial commit");

        const project = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const created = yield* admin.request({
              type: "create-project",
              name: "Delete",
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

        const database = new DatabaseSync(path.join(dataDir, "chef.sqlite"));
        const tasks = yield* Effect.forEach(["doomed", "running"], (name) =>
          Effect.promise(async () => {
            const taskId = randomUUID();
            const workspacePath = path.join(dataDir, "worktrees", taskId, "repository");
            const thread = path.join(dataDir, "conversations", taskId);
            const branch = `feature/${name}`;
            await mkdir(path.dirname(workspacePath), { recursive: true });
            await mkdir(thread, { recursive: true });
            await writeFile(path.join(thread, "events.jsonl"), "{}\n");
            git("-C", repository, "worktree", "add", "-q", "-b", branch, workspacePath);
            await writeFile(path.join(workspacePath, "uncommitted.txt"), "Lost on delete\n");

            database
              .prepare(
                "INSERT INTO tasks (id, project_id, name, mode, harness_id) VALUES (?, ?, ?, ?, NULL)",
              )
              .run(taskId, project.projectId, name, "worktree");

            database
              .prepare(
                "INSERT INTO task_workspaces (task_id, project_id, repository_id, branch, workspace_path) VALUES (?, ?, ?, ?, ?)",
              )
              .run(taskId, project.projectId, project.repositoryId, branch, workspacePath);

            return { taskId, workspacePath, thread, branch };
          }),
        );

        database.close();
        const [doomed, running] = tasks;
        assert.ok(doomed && running);

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();

            rejected(
              yield* admin.request({ type: "delete-task", taskId: randomUUID() }),
              "no longer exists",
            );

            const opened = yield* admin.request({
              type: "open-terminal",
              taskId: running.taskId,
              cols: 80,
              rows: 24,
            });

            assert.ok(opened.type === "terminal-opened", JSON.stringify(opened));

            rejected(
              yield* admin.request({ type: "delete-task", taskId: running.taskId }),
              "Stop it, then delete",
            );

            assert.ok(
              yield* Effect.promise(() => exists(running.workspacePath)),
              "a busy task keeps its worktree",
            );

            const deleted = yield* admin.request({
              type: "delete-task",
              taskId: doomed.taskId,
            });

            assert.ok(deleted.type === "snapshot", JSON.stringify(deleted));
            assert.deepEqual(
              deleted.snapshot.tasks.map((task) => task.id),
              [running.taskId],
              "only the deleted task leaves the snapshot",
            );

            yield* admin.request({ type: "terminate-terminal", sessionId: opened.session.id });
            yield* eventually("the terminal to stop", () =>
              snapshotOf(admin).pipe(
                Effect.map((snapshot) =>
                  snapshot.sessions.every(
                    (session) => session.kind !== "terminal" || session.status !== "running",
                  ),
                ),
              ),
            );

            admin.close();
          }),
        );

        assert.equal(yield* Effect.promise(() => exists(doomed.workspacePath)), false);
        assert.equal(
          yield* Effect.promise(() => exists(path.dirname(doomed.workspacePath))),
          false,
          "the task's worktrees directory is removed",
        );

        assert.equal(yield* Effect.promise(() => exists(doomed.thread)), false);
        assert.ok(yield* Effect.promise(() => exists(running.thread)));
        assert.ok(yield* Effect.promise(() => exists(repository)), "the checkout stays");
        assert.match(
          git("-C", repository, "branch", "--list", doomed.branch),
          /feature\/doomed/,
          "the branch stays",
        );

        const reopened = new DatabaseSync(path.join(dataDir, "chef.sqlite"));
        const count = (table: string, column: string) =>
          reopened
            .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column} = ?`)
            .get(doomed.taskId)?.count;

        assert.equal(count("tasks", "id"), 0);
        assert.equal(count("task_workspaces", "task_id"), 0);
        assert.equal(count("thread_events", "task_id"), 0);
        reopened.close();
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("Deleting a task removed its worktree, thread and rows only.");
