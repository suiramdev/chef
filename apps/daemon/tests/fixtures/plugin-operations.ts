import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command, Response } from "@chef/protocol";
import { Effect, Schedule } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";
import { greet, pairPhone, reply } from "./phone-client";

const pot = (log: string) => `
import { appendFileSync } from "node:fs";
import { definePlugin } from "@usechef/plugin-sdk/daemon";

const note = (entry) => appendFileSync(${JSON.stringify(log)}, JSON.stringify(entry) + "\\n");
const refuseBurning = (text) => { if (text.includes("burn")) throw new Error("Nothing burns here"); };
const failLate = (text) => { if (text.includes("late")) throw new Error("Too late"); };

export default definePlugin((chef) => {
  const missionOf = async ({ missionId }) => (await chef.missions()).find(({ id }) => id === missionId);

  chef.operation("mission.archive", async (next, input) => {
    const { name } = await missionOf(input);
    refuseBurning(name);
    await next(input);
    note({ archived: input.missionId, stable: (await missionOf(input)).archived });
    failLate(name);
  });

  chef.operation("message.send", async (next, input) => {
    refuseBurning(input.text);
    await next({ ...input, to: { type: "agent", agentId: "elsewhere" }, text: input.text + " Season it." });
    note({ sent: input });
  });

  chef.operation("changes.commit", async (next, input) => {
    refuseBurning(input.message);
    const { commit } = await next({ ...input, repositoryId: "elsewhere", message: "feat: " + input.message });
    const { workspaces } = await missionOf(input);
    note({ commit, in: workspaces.find(({ repositoryId }) => repositoryId === input.repositoryId).path });
    failLate(input.message);
  });

  chef.operation("pull-request.open", async (next, input) => {
    refuseBurning(input.title);
    const opened = await next({ ...input, from: "elsewhere", title: "feat: " + input.title });
    note({ opened, from: input.from });
  });
});
`;

const routes = {
  "POST repos/acme/app/pulls": { number: 13, html_url: "https://github.com/acme/app/pull/13" },
};

const noContext = { mentions: [], attachmentIds: [] };

const late = "Pot failed after Chef had already done this: Too late";

const linesOf = (file: string) =>
  readFile(file, "utf8").then(
    (text) =>
      text
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    () => [],
  );

const snapshotOf = (client: DaemonClient) =>
  Effect.map(
    client.request({ type: "snapshot" }),
    (response) => reply(response, "snapshot").snapshot,
  );

const failure = (response: Response) => reply(response, "error").message;

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-operations-")))),
    (directory) =>
      Effect.gen(function* () {
        const dataDir = path.join(directory, "data");
        const root = path.join(directory, "pot");
        const bin = path.join(directory, "bin");
        const checkout = path.join(directory, "app");
        const log = path.join(directory, "pot.log");
        const ghLog = path.join(directory, "gh.log");
        const ghRoutes = path.join(directory, "routes.json");

        const environment: NodeJS.ProcessEnv = {
          ...process.env,
          CHEF_SECRET_STORE: "file",
          CHEF_OPENCODE_PATH: process.execPath,
          PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
          FAKE_GH_ROUTES: ghRoutes,
          FAKE_GH_LOG: ghLog,
        };

        delete environment.CHEF_DAEMON_TCP;

        delete environment.CHEF_DAEMON_TOKEN;

        delete environment.CHEF_DAEMON_MANAGED;

        const git = (cwd: string, ...args: string[]) =>
          execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: environment }).trim();

        yield* Effect.promise(async () => {
          await Promise.all(
            [dataDir, root, bin, checkout].map((folder) => mkdir(folder, { mode: 0o700 })),
          );

          await writeFile(ghRoutes, JSON.stringify({ routes, graphql: [] }));
          await copyFile(process.env.CHEF_TEST_FAKE_GH!, path.join(bin, "gh"));
          await chmod(path.join(bin, "gh"), 0o755);
          await writeFile(path.join(root, "daemon.js"), pot(log));
          await writeFile(
            path.join(root, "package.json"),
            JSON.stringify({
              name: "chef-pot",
              type: "module",
              chef: { id: "pot", name: "Pot", sdk: "^0.1.0", daemon: "daemon.js" },
            }),
          );
        });

        git(checkout, "init", "--quiet", "--initial-branch=main");
        git(checkout, "config", "user.name", "Chef");
        git(checkout, "config", "user.email", "chef@example.invalid");
        git(checkout, "config", "commit.gpgsign", "false");
        git(checkout, "commit", "--quiet", "--allow-empty", "--message", "Initial");
        git(checkout, "remote", "add", "origin", "https://github.com/acme/app.git");

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const desktop = yield* daemon.unix();

            yield* greet(desktop, "desktop");

            const { listener } = reply(
              yield* desktop.request({
                type: "enable-remote-listener",
                host: "127.0.0.1",
                port: 0,
              }),
              "remote-listener",
            );

            const address = `127.0.0.1:${listener.port}`;
            const phone = yield* pairPhone(daemon, desktop, address, ["read", "operate", "git"]);
            const reader = yield* pairPhone(daemon, desktop, address, ["read"]);

            yield* desktop.request({ type: "install-plugin-package", source: root });

            const { projectId } = reply(
              yield* desktop.request({
                type: "create-project",
                name: "App",
                sources: [{ type: "local", path: checkout }],
              }),
              "project-created",
            );

            const { agentAccounts, bots } = yield* snapshotOf(desktop);
            const agentAccountId = agentAccounts[0]?.id;

            assert.ok(agentAccountId);

            const missionOf = (id: string) =>
              Effect.map(snapshotOf(desktop), ({ missions }) => {
                const mission = missions.find((item) => item.id === id);

                assert.ok(mission);

                return mission;
              });

            const startMission = (name: string) =>
              Effect.gen(function* () {
                const { missionId } = reply(
                  yield* desktop.request({
                    type: "start-mission",
                    projectId,
                    agentAccountId,
                    model: null,
                    effort: null,
                    approvalMode: "ask",
                    mode: "worktree",
                    prompt: "Cook.",
                    context: noContext,
                  }),
                  "mission-started",
                );

                yield* Effect.flatMap(snapshotOf(desktop), ({ activity, missions }) =>
                  activity.some((entry) => entry.missionId === missionId) ||
                  missions.find(({ id }) => id === missionId)?.workspaces.length !== 1
                    ? Effect.fail(new Error("The mission is still starting"))
                    : Effect.void,
                ).pipe(Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }));

                yield* desktop.request({ type: "rename-mission", missionId, name });

                return yield* missionOf(missionId);
              });

            const notes = Effect.promise(() => linesOf(log));
            const soup = yield* startMission("Soup");
            const burnt = yield* startMission("Never burn this");
            const [workspace] = soup.workspaces;

            assert.ok(workspace);
            const { repositoryId, workspacePath } = workspace;

            const message = (prompt: string): Command => ({
              type: "send-message",
              missionId: soup.id,
              prompt,
              model: null,
              effort: null,
              approvalMode: "ask",
              context: noContext,
            });

            const agentMessage = (prompt: string): Command => ({
              type: "send-agent-message",
              botId: bots[0]!.id,
              prompt,
              context: noContext,
            });

            const commit = (text: string): Command => ({
              type: "workspace-git",
              missionId: soup.id,
              repositoryId,
              action: { kind: "commit", message: text, amend: false, push: false },
            });

            const fromMission = (title: string): Command => ({
              type: "create-pull-request",
              missionId: soup.id,
              repositoryId,
              title,
              body: "",
            });

            const fromBranch = (title: string): Command => ({
              type: "open-pull-request",
              repository: { provider: "github", hostname: "github.com", repository: "acme/app" },
              base: "main",
              head: "feature/soup",
              title,
              body: "",
              draft: true,
              reviewers: [],
              assignees: [],
              labels: [],
              milestone: null,
            });

            const archive = (missionId: string, archived = true): Command => ({
              type: "set-mission-archived",
              missionId,
              archived,
            });

            const burning = [
              archive(burnt.id),
              message("Please burn it."),
              agentMessage("Please burn it."),
              commit("burn"),
              fromMission("burn"),
              fromBranch("burn"),
            ];

            for (const command of burning) {
              const { code } = reply(yield* reader.request(command), "error");

              assert.equal(code, "forbidden", command.type);
            }

            for (const [index, client] of [desktop, phone].entries()) {
              yield* Effect.promise(() =>
                writeFile(path.join(workspacePath, `${index}.txt`), "carrot\n"),
              );

              const head = git(workspacePath, "rev-parse", "HEAD");

              for (const command of burning)
                assert.equal(
                  failure(yield* client.request(command)),
                  "Pot stopped this: Nothing burns here",
                  command.type,
                );

              assert.equal((yield* missionOf(burnt.id)).archivedAt, null);
              assert.equal(git(workspacePath, "rev-parse", "HEAD"), head);

              const before = (yield* notes).length;

              reply(yield* client.request(message("Cook the rice.")), "thread-ack");

              const { changes } = reply(
                yield* client.request(commit("Add carrots")),
                "workspace-changes",
              );

              assert.deepEqual(changes.files, []);
              assert.equal(git(workspacePath, "log", "-1", "--format=%s"), "feat: Add carrots");

              const { item } = reply(
                yield* client.request(fromBranch("Soup")),
                "pull-request-opened",
              );

              assert.equal(item.number, 13);

              const stew = yield* startMission("Stew");

              reply(yield* client.request(archive(stew.id)), "snapshot");
              assert.notEqual((yield* missionOf(stew.id)).archivedAt, null);

              assert.deepEqual((yield* notes).slice(before), [
                {
                  sent: {
                    to: { type: "mission", missionId: soup.id },
                    sentBy: { type: "user" },
                    text: "Cook the rice.",
                  },
                },
                { commit: git(workspacePath, "rev-parse", "HEAD"), in: workspacePath },
                {
                  opened: { number: 13, url: "https://github.com/acme/app/pull/13" },
                  from: "branch",
                },
                { archived: stew.id, stable: true },
              ]);
            }

            const thread = reply(
              yield* desktop.request({ type: "thread", missionId: soup.id, after: 0 }),
              "thread-state",
            );

            assert.equal(
              JSON.stringify(thread.events).split("Cook the rice. Season it.").length,
              3,
              "both messages reached this mission, as the override changed them",
            );

            const created = yield* Effect.promise(() => linesOf(ghLog));

            assert.deepEqual(
              created.filter(({ method }) => method === "POST").map(({ input }) => input.title),
              ["feat: Soup", "feat: Soup"],
              "a refused pull request never reaches the forge",
            );

            yield* Effect.promise(() => writeFile(path.join(workspacePath, "late.txt"), "salt\n"));
            assert.equal(failure(yield* desktop.request(commit("late salt"))), late);
            assert.equal(git(workspacePath, "log", "-1", "--format=%s"), "feat: late salt");

            const pie = yield* startMission("A late pie");

            assert.equal(failure(yield* phone.request(archive(pie.id))), late);

            yield* Effect.suspend(() =>
              desktop.pushes.some(
                (push) =>
                  push.type === "snapshot-changed" &&
                  push.snapshot.missions.some(
                    ({ id, archivedAt }) => id === pie.id && archivedAt !== null,
                  ),
              )
                ? Effect.void
                : Effect.fail(new Error("The desktop never heard of the archived mission")),
            ).pipe(Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }));

            const count = (yield* notes).length;

            reply(yield* phone.request(archive(pie.id, false)), "snapshot");
            assert.equal((yield* missionOf(pie.id)).archivedAt, null);
            assert.equal((yield* notes).length, count, "unarchiving isn't an archive");
          }),
        );
      }),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  ),
);

console.log("Overrides of every operation applied to the desktop and to a phone.");
