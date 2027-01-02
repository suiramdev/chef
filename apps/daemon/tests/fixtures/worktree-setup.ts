import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase } from "@chef/database";
import { type Mission, type ThreadEvent, worktreeSetupToolName } from "@chef/domain";
import { Effect } from "effect";

import { inspectRepository } from "../../src/projects/repositories";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  Threads,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
} from "../controlled-agent";
import { type ModelStep } from "../fake-agent/model";

const execute = promisify(execFile);

const git = async (cwd: string, ...args: string[]) =>
  (
    await execute("git", [
      "-C",
      cwd,
      "-c",
      "user.name=Chef",
      "-c",
      "user.email=chef@example.invalid",
      ...args,
    ])
  ).stdout.trim();

async function repositoryWith(directory: string, name: string, script: string) {
  const checkout = path.join(directory, name);

  await mkdir(checkout);
  await git(checkout, "init", "--initial-branch=main");
  await writeFile(path.join(checkout, ".gitignore"), ".env\ncount\n");
  await writeFile(path.join(checkout, "setup.mjs"), script);
  await git(checkout, "add", ".");
  await git(checkout, "commit", "-m", "Initial");
  await writeFile(path.join(checkout, ".env"), `NAME=${name}`);

  return inspectRepository(checkout);
}

const counts = `import { appendFileSync, readFileSync } from "node:fs";
appendFileSync("count", "x");
console.log("set up " + readFileSync(".env", "utf8").length);`;

const fails = `console.log("no such package"); process.exit(3);`;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-worktree-setup-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);
        const dataDirectory = path.join(directory, "data");

        await mkdir(dataDirectory, { mode: 0o700 });
        const filename = path.join(directory, "chef.sqlite");
        const app = await repositoryWith(directory, "app", counts);
        const api = await repositoryWith(directory, "api", fails);
        const first = await openDatabase(filename);
        const projectId = await first.createProject("Pantry", [app, api]);
        const stored = (await first.snapshot()).projects[0]!.repositories;
        const appId = stored.find(({ name }) => name === "app")!.id;
        const apiId = stored.find(({ name }) => name === "api")!.id;

        assert.ok(stored.every(({ worktreeSetup }) => worktreeSetup === undefined));

        const setup = { files: [".env", "gone"], command: "node setup.mjs" };

        assert.ok(await first.setRepositoryWorktreeSetup(projectId, appId, setup));
        assert.ok(
          await first.setRepositoryWorktreeSetup(projectId, apiId, {
            files: [],
            command: "node setup.mjs",
          }),
        );

        await first.close();
        const database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            assert.deepEqual(
              (await database.snapshot()).projects[0]!.repositories.find(({ id }) => id === appId)
                ?.worktreeSetup,
              setup,
              "the settings survive a restart",
            );

            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const threads = new Threads(database, dataDirectory, accounts);
            const prompts: string[] = [];

            const answer: ModelStep = async (context) => {
              prompts.push(said(context.messages.findLast((message) => message.role === "user")));

              return reply("Done.");
            };

            const workspaceOf = async (missionId: string, repositoryId: string) =>
              (await database.snapshot()).missions
                .find(({ id }) => id === missionId)
                ?.workspaces.find((workspace) => workspace.repositoryId === repositoryId)
                ?.workspacePath;

            const setups = (missionId: string) =>
              threads.events.filter(
                (event): event is Extract<ThreadEvent, { type: "tool-activity" }> =>
                  event.type === "tool-activity" &&
                  event.missionId === missionId &&
                  event.toolName === worktreeSetupToolName &&
                  event.status !== "running",
              );

            const start = async (
              mentioned: ReadonlyArray<string>,
              options: { mode?: "checkout"; existing?: string } = {},
            ) => {
              agent.script(answer);
              const mission = await threads.manager.start({
                type: "start-mission",
                projectId,
                agentAccountId,
                model: fakeModel,
                effort: null,
                approvalMode: "auto",
                mode: options.mode ?? "worktree",
                prompt: "Cook.",
                existingBranches: options.existing
                  ? [{ repositoryId: appId, branch: options.existing }]
                  : [],
                context: context(mentioned),
              });

              await threads.completed(mission);

              return mission;
            };

            const context = (repositoryIds: ReadonlyArray<string>) => ({
              mentions: repositoryIds.map((repositoryId, index) => ({
                start: index,
                end: index + 1,
                target: { type: "repository" as const, repositoryId },
              })),
              attachmentIds: [],
            });

            const send = async (
              mission: Pick<Mission, "id">,
              prompt: string,
              mentioned: ReadonlyArray<string> = [],
            ) => {
              const after = threads.events.length;

              agent.script(answer);
              await threads.manager.send({
                type: "send-message",
                missionId: mission.id,
                prompt,
                model: fakeModel,
                effort: null,
                approvalMode: "auto",
                context: context(mentioned),
              });

              const status = await threads.ended(mission.id, after);

              assert.equal(status.status, "completed", status.message ?? undefined);
            };

            const count = async (missionId: string) =>
              readFile(path.join((await workspaceOf(missionId, appId))!, "count"), "utf8");

            const mission = await start([appId]);
            const workspace = (await workspaceOf(mission.id, appId))!;

            assert.equal(await readFile(path.join(workspace, ".env"), "utf8"), "NAME=app");
            assert.equal(await count(mission.id), "x");
            assert.deepEqual(
              setups(mission.id).map(({ status, output }) => [status, output?.trim()]),
              [["failed", "set up 8\ngone wasn't copied: it doesn't exist."]],
            );

            assert.ok(
              threads.events.findIndex(({ type }) => type === "tool-activity") <
                threads.events.findIndex(
                  (event) => event.type === "run-status" && event.status === "running",
                ),
              "the setup ends before the agent starts",
            );

            assert.match(prompts.at(-1)!, /gone wasn't copied: it doesn't exist\./);

            await send(mission, "Continue.");
            assert.equal(await count(mission.id), "x", "the setup runs once per worktree");
            assert.doesNotMatch(prompts.at(-1)!, /wasn't copied/);

            await send(mission, "And the API.", [apiId]);
            assert.equal(await count(mission.id), "x");
            assert.equal(setups(mission.id).at(-1)?.status, "failed");
            assert.match(
              prompts.at(-1)!,
              /no such package\s+The setup command failed with exit code 3\./,
            );

            assert.ok(!existsSync(path.join((await workspaceOf(mission.id, apiId))!, ".env")));

            const response = threads.events.find(
              (event): event is Extract<ThreadEvent, { type: "message-start" }> =>
                event.type === "message-start" && event.role === "assistant",
            )!;

            const forked = await threads.manager.fork(mission.id, mission.id, response.messageId);

            assert.ok(!existsSync(path.join((await workspaceOf(forked.id, appId))!, "count")));
            await database.setRepositoryWorktreeSetup(projectId, appId, {
              ...setup,
              files: [".env"],
            });

            await send(forked, "Try again.");
            assert.equal(await count(forked.id), "x");

            await git(app.repositoryPath, "branch", "ready");
            const existing = await start([appId], { existing: "ready" });

            assert.equal(await count(existing.id), "x");

            const both = await start([appId, apiId]);

            assert.deepEqual(
              setups(both.id)
                .map(({ status }) => status)
                .toSorted(),
              ["completed", "failed"],
            );

            const checkout = await start([appId], { mode: "checkout" });

            assert.deepEqual(setups(checkout.id), []);
            assert.ok(!existsSync(path.join(app.repositoryPath, "count")));

            await database.setRepositoryWorktreeSetup(projectId, appId, null);
            const plain = await start([appId]);

            assert.deepEqual(setups(plain.id), []);
            assert.ok(!existsSync(path.join((await workspaceOf(plain.id, appId))!, ".env")));

            await threads.manager.close();
            assert.deepEqual(threads.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write("Worktrees were set up once, before the agent's first turn.\n");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
