import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { protocolVersion, type Response } from "@chef/protocol";
import { Effect, Schedule } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";

const token = randomBytes(32).toString("base64url");
const address = `127.0.0.1:${20_000 + Math.floor(Math.random() * 20_000)}`;

const environment: NodeJS.ProcessEnv = {
  ...process.env,
  CHEF_DAEMON_TCP: address,
  CHEF_DAEMON_TOKEN: token,
  CHEF_DAEMON_TOKEN_SCOPES: "read,operate",
};

delete environment.CHEF_DAEMON_MANAGED;

function git(...args: ReadonlyArray<string>): void {
  execFileSync("git", ["-c", "user.name=Chef", "-c", "user.email=chef@example.invalid", ...args], {
    stdio: "ignore",
  });
}

const eventually = (description: string, check: () => boolean) =>
  Effect.suspend(() =>
    check() ? Effect.void : Effect.fail(new Error(`Still waiting: ${description}`)),
  ).pipe(Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }));

function refused(response: Response): boolean {
  return response.type === "error" && response.message.includes("isn't allowed");
}

function terminalOutput(client: DaemonClient): string {
  return client.pushes
    .flatMap((push) =>
      push.type === "terminal-event" && push.event.type === "data" ? [push.event.data] : [],
    )
    .join("");
}

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-scopes-"))),
    (dataDir) =>
      Effect.gen(function* () {
        const repository = path.join(dataDir, "repository");
        yield* Effect.promise(async () => {
          await mkdir(repository, { recursive: true });
          await writeFile(path.join(repository, "README.md"), "Scopes\n");
        });

        git("-C", repository, "init", "-q", "-b", "main");
        git("-C", repository, "add", ".");
        git("-C", repository, "commit", "-q", "-m", "Initial commit");

        const project = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const created = yield* admin.request({
              type: "create-project",
              name: "Scopes",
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
        git("-C", repository, "worktree", "add", "-q", "-b", "feature/scopes", workspacePath);
        const database = new DatabaseSync(path.join(dataDir, "chef.sqlite"));
        database
          .prepare(
            "INSERT INTO missions (id, project_id, name, mode, harness_id) VALUES (?, ?, ?, ?, NULL)",
          )
          .run(missionId, project.projectId, "Scoped work", "worktree");

        database
          .prepare(
            "INSERT INTO mission_workspaces (mission_id, project_id, repository_id, branch, workspace_path) VALUES (?, ?, ?, ?, ?)",
          )
          .run(missionId, project.projectId, project.repositoryId, "feature/scopes", workspacePath);

        database.close();

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const remote = yield* daemon.tcp(address, token);
            const beforeHello = yield* remote.request({ type: "snapshot" });
            assert.ok(beforeHello.type === "error" && beforeHello.message.includes("hello"));

            const hello = yield* remote.request({
              type: "hello",
              protocolVersion,
              client: { kind: "mobile", version: "test" },
            });

            assert.ok(hello.type === "hello");
            assert.deepEqual(hello.scopes, ["read", "operate"]);

            const visible = yield* remote.request({ type: "snapshot" });
            assert.ok(visible.type === "snapshot", JSON.stringify(visible));
            const piAccount = visible.snapshot.agentAccounts.find(
              (item) => item.harnessId === "chef",
            );

            assert.ok(piAccount);
            assert.notEqual(
              (yield* remote.request({ type: "set-mission-read", missionId, read: true })).type,
              "error",
              "operate commands run",
            );

            const forbidden = [
              yield* remote.request({ type: "open-terminal", missionId, cols: 80, rows: 24 }),
              yield* remote.request({
                type: "workspace-git",
                missionId,
                repositoryId: project.repositoryId,
                action: { kind: "commit", message: "Not allowed", amend: false, push: false },
              }),
              yield* remote.request({ type: "create-project", name: "Nope", sources: [] }),
              yield* remote.request({
                type: "set-agent-account-title-model",
                agentAccountId: piAccount.id,
                model: null,
              }),
              yield* remote.request({ type: "rename-machine", name: "Hijacked" }),
              yield* remote.request({
                type: "save-rule-proposal",
                proposalId: missionId,
                rule: "Not allowed.",
              }),
              yield* remote.request({ type: "refuse-rule-proposal", proposalId: missionId }),
              yield* remote.request({
                type: "set-repository-worktree-setup",
                projectId: project.projectId,
                repositoryId: project.repositoryId,
                setup: { files: [], command: "echo hijacked" },
              }),
            ];

            assert.deepEqual(
              forbidden.map(refused),
              [true, true, true, true, true, true, true, true],
              JSON.stringify(forbidden),
            );

            const admin = yield* daemon.unix();
            const opened = yield* admin.request({
              type: "open-terminal",
              missionId,
              cols: 80,
              rows: 24,
            });

            assert.ok(opened.type === "terminal-opened", JSON.stringify(opened));

            const typed = yield* admin.request({
              type: "terminal-input",
              sessionId: opened.session.id,
              data: "echo scope-$((40 + 2))\n",
            });

            assert.notEqual(typed.type, "error");
            yield* eventually("the admin terminal output", () =>
              terminalOutput(admin).includes("scope-42"),
            );

            assert.equal((yield* remote.request({ type: "snapshot" })).type, "snapshot");
            assert.ok(
              remote.pushes.some((push) => push.type === "snapshot-changed"),
              "a read token still receives snapshot changes",
            );

            assert.equal(
              remote.pushes.filter((push) => push.type === "terminal-event").length,
              0,
              "terminal output never reaches a token without the terminal scope",
            );

            yield* admin.request({ type: "terminate-terminal", sessionId: opened.session.id });
            admin.close();
            remote.close();
          }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("Scoped tokens ran only their commands and never saw terminal output.");
