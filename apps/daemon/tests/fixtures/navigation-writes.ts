import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Response, Snapshot } from "@chef/protocol";
import { Effect, Schedule } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";

const { CHEF_DAEMON_MANAGED: _managed, CHEF_DAEMON_TCP: _tcp, ...environment } = process.env;

function git(...args: ReadonlyArray<string>): void {
  execFileSync("git", ["-c", "user.name=Chef", "-c", "user.email=chef@example.invalid", ...args], {
    stdio: "ignore",
  });
}

const eventually = (description: string, check: () => boolean) =>
  Effect.suspend(() =>
    check() ? Effect.void : Effect.fail(new Error(`Still waiting: ${description}`)),
  ).pipe(Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }));

const pushedSnapshots = (client: DaemonClient): ReadonlyArray<Snapshot> =>
  client.pushes.flatMap((push) => (push.type === "snapshot-changed" ? [push.snapshot] : []));

function acknowledged(response: Response): void {
  assert.equal(response.type, "ack", JSON.stringify(response));
}

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-navigation-")))),
    (dataDir) =>
      Effect.gen(function* () {
        const repository = path.join(dataDir, "repository");
        yield* Effect.promise(async () => {
          await mkdir(repository, { recursive: true });
          await writeFile(path.join(repository, "README.md"), "Navigation\n");
        });

        git("-C", repository, "init", "-q", "-b", "main");
        git("-C", repository, "add", ".");
        git("-C", repository, "commit", "-q", "-m", "Initial commit");

        const project = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const created = yield* admin.request({
              type: "create-project",
              name: "Navigation",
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

        const missionId = randomUUID();
        const workspacePath = path.join(dataDir, "worktrees", missionId);
        yield* Effect.promise(() => mkdir(path.dirname(workspacePath), { recursive: true }));
        git("-C", repository, "worktree", "add", "-q", "-b", "feature/navigation", workspacePath);
        const database = new DatabaseSync(path.join(dataDir, "chef.sqlite"));
        database
          .prepare(
            "INSERT INTO missions (id, project_id, name, mode, harness_id) VALUES (?, ?, ?, ?, NULL)",
          )
          .run(missionId, project.projectId, "Navigation work", "worktree");

        database
          .prepare(
            "INSERT INTO mission_workspaces (mission_id, project_id, repository_id, branch, workspace_path) VALUES (?, ?, ?, ?, ?)",
          )
          .run(
            missionId,
            project.projectId,
            project.repositoryId,
            "feature/navigation",
            workspacePath,
          );

        database.close();

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const actor = yield* daemon.unix();
            const observer = yield* daemon.unix();
            const mission = (snapshot: Snapshot) =>
              snapshot.missions.find((item) => item.id === missionId);

            const markRead = (read: boolean) =>
              Effect.gen(function* () {
                acknowledged(yield* actor.request({ type: "set-mission-read", missionId, read }));
                yield* eventually(
                  `a pushed snapshot with the Mission ${read ? "read" : "unread"}`,
                  () =>
                    pushedSnapshots(observer).some(
                      (snapshot) => (mission(snapshot)?.lastReadAt !== null) === read,
                    ),
                );
              });

            const pushesBefore = pushedSnapshots(observer).length;

            acknowledged(yield* actor.request({ type: "select-mission", missionId }));
            yield* markRead(true);

            assert.equal(
              pushedSnapshots(observer).length - pushesBefore,
              1,
              "selecting a Mission publishes no snapshot; marking it read publishes one",
            );

            const stored = yield* actor.request({ type: "snapshot" });
            assert.ok(stored.type === "snapshot");
            assert.equal(stored.snapshot.lastMissionId, missionId);

            const unchanged = yield* Effect.all(
              Array.from({ length: 5 }, () =>
                actor.request({ type: "refresh-mission", missionId }),
              ),
              { concurrency: "unbounded" },
            );

            unchanged.forEach(acknowledged);

            const beforeUnread = pushedSnapshots(observer).length;
            acknowledged(yield* actor.request({ type: "set-mission-read", missionId, read: true }));
            yield* markRead(false);

            assert.equal(
              pushedSnapshots(observer).length - beforeUnread,
              1,
              "refreshing an unchanged checkout or marking a read Mission read again publishes no snapshot",
            );

            git("-C", workspacePath, "checkout", "-q", "--detach");
            acknowledged(yield* actor.request({ type: "refresh-mission", missionId }));
            yield* eventually("a pushed snapshot with the detached checkout", () =>
              pushedSnapshots(observer).some(
                (snapshot) => mission(snapshot)?.workspaces[0]?.branch === null,
              ),
            );

            const missing = yield* actor.request({
              type: "set-mission-read",
              missionId: randomUUID(),
              read: true,
            });

            assert.equal(missing.type, "error", JSON.stringify(missing));

            const movedPath = `${workspacePath}-moved`;
            yield* Effect.promise(async () => {
              await rename(workspacePath, movedPath);
              await symlink(movedPath, workspacePath, "dir");
            });

            const moved = yield* Effect.all(
              Array.from({ length: 5 }, () =>
                actor.request({ type: "refresh-mission", missionId }),
              ),
              { concurrency: "unbounded" },
            );

            for (const response of moved)
              assert.ok(
                response.type === "error" && response.message.includes("checkout has moved"),
                JSON.stringify(response),
              );

            actor.close();
            observer.close();
          }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("Navigation writes replied with acks and published only real changes.");
