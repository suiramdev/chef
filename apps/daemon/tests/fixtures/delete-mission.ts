import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Response } from "@chef/protocol";
import { Effect, Schedule } from "effect";

import { withDaemon } from "./daemon-client";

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

const eventually = (description: string, check: () => Effect.Effect<boolean, Error>) =>
  check().pipe(
    Effect.flatMap((done) =>
      done ? Effect.void : Effect.fail(new Error(`Still waiting: ${description}`)),
    ),
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }),
  );

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () =>
      realpath(await mkdtemp(path.join(tmpdir(), "chef-delete-mission-"))),
    ),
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
        const missions = yield* Effect.forEach(["doomed", "running"], (name) =>
          Effect.promise(async () => {
            const missionId = randomUUID();
            const workspacePath = path.join(dataDir, "worktrees", missionId, "repository");
            const thread = path.join(dataDir, "conversations", missionId);
            const branch = `feature/${name}`;
            await mkdir(path.dirname(workspacePath), { recursive: true });
            await mkdir(thread, { recursive: true });
            await writeFile(path.join(thread, "events.jsonl"), "{}\n");
            git("-C", repository, "worktree", "add", "-q", "-b", branch, workspacePath);
            await writeFile(path.join(workspacePath, "uncommitted.txt"), "Lost on delete\n");

            database
              .prepare(
                "INSERT INTO missions (id, project_id, name, mode, harness_id) VALUES (?, ?, ?, ?, NULL)",
              )
              .run(missionId, project.projectId, name, "worktree");

            database
              .prepare(
                "INSERT INTO mission_workspaces (mission_id, project_id, repository_id, branch, workspace_path) VALUES (?, ?, ?, ?, ?)",
              )
              .run(missionId, project.projectId, project.repositoryId, branch, workspacePath);

            return { missionId, workspacePath, thread, branch };
          }),
        );

        database.close();
        const [doomed, running] = missions;
        assert.ok(doomed && running);

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();

            rejected(
              yield* admin.request({ type: "delete-mission", missionId: randomUUID() }),
              "no longer exists",
            );

            const opened = yield* admin.request({
              type: "open-terminal",
              missionId: running.missionId,
              cols: 80,
              rows: 24,
            });

            assert.ok(opened.type === "terminal-opened", JSON.stringify(opened));

            const stopped = yield* admin.request({
              type: "delete-mission",
              missionId: running.missionId,
            });

            assert.ok(stopped.type === "snapshot", JSON.stringify(stopped));
            assert.deepEqual(
              stopped.snapshot.missions.map((mission) => mission.id),
              [doomed.missionId],
              "a mission with a running terminal is deleted",
            );

            assert.ok(
              stopped.snapshot.sessions.every(
                (session) => session.id !== opened.session.id || session.status !== "running",
              ),
              "deleting a mission stops its terminal",
            );

            const deleted = yield* admin.request({
              type: "delete-mission",
              missionId: doomed.missionId,
            });

            assert.ok(deleted.type === "snapshot", JSON.stringify(deleted));
            assert.deepEqual(
              deleted.snapshot.missions.map((mission) => mission.id),
              [],
              "the deleted mission leaves the snapshot",
            );

            yield* eventually("the trash to discard the deleted missions' folders", () =>
              Effect.promise(async () => {
                const left = await Promise.all(
                  missions.flatMap((mission) =>
                    [
                      path.dirname(mission.workspacePath),
                      mission.thread,
                      path.join(dataDir, "worktrees", ".trash", mission.missionId),
                      path.join(dataDir, "conversations", ".trash", mission.missionId),
                    ].map(exists),
                  ),
                );

                return left.every((present) => !present);
              }),
            );

            const worktrees = git("-C", repository, "worktree", "list", "--porcelain");

            for (const mission of missions)
              assert.doesNotMatch(
                worktrees,
                new RegExp(mission.missionId),
                "Git forgets the deleted worktree",
              );

            admin.close();
          }),
        );

        assert.equal(yield* Effect.promise(() => exists(doomed.workspacePath)), false);
        assert.equal(
          yield* Effect.promise(() => exists(path.dirname(doomed.workspacePath))),
          false,
          "the mission's worktrees directory is removed",
        );

        assert.equal(yield* Effect.promise(() => exists(doomed.thread)), false);
        assert.equal(yield* Effect.promise(() => exists(running.thread)), false);
        assert.ok(yield* Effect.promise(() => exists(repository)), "the checkout stays");
        assert.match(
          git("-C", repository, "branch", "--list", doomed.branch),
          /feature\/doomed/,
          "the branch stays",
        );

        const reopened = new DatabaseSync(path.join(dataDir, "chef.sqlite"));
        const count = (table: string, column: string, missionId: string) =>
          reopened
            .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column} = ?`)
            .get(missionId)?.count;

        for (const { missionId } of missions) {
          assert.equal(count("missions", "id", missionId), 0);
          assert.equal(count("mission_workspaces", "mission_id", missionId), 0);
          assert.equal(count("thread_events", "mission_id", missionId), 0);
          assert.equal(count("sessions", "mission_id", missionId), 0);
        }

        reopened.close();
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log(
  "Deleting missions, even with a running terminal, removed their worktrees, threads and rows.",
);
