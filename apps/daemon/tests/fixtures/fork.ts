import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase } from "@chef/database";
import { withoutRewoundRuns, type Mission } from "@chef/domain";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { ThreadError } from "../../src/threads/errors";
import {
  Threads,
  createPantry,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
} from "../controlled-agent";
import type { ModelStep, Message } from "../fake-agent/model";

const execute = promisify(execFile);
const prompts = ["Taste one.", "Taste two.", "Taste three.", "Taste four.", "Taste five."] as const;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-fork-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const checkout = repository.repositoryPath;
        const git = async (cwd: string, ...args: string[]) =>
          (await execute("git", ["-C", cwd, ...args])).stdout.trim();

        await writeFile(path.join(checkout, "recipe.txt"), "flour\n");
        await git(checkout, "add", "recipe.txt");
        await git(
          checkout,
          "-c",
          "user.name=Chef",
          "-c",
          "user.email=chef@example.invalid",
          "commit",
          "-m",
          "Recipe",
        );

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const threads = new Threads(database, dataDirectory, accounts);
            const seen: string[][] = [];

            const answer =
              (text: string): ModelStep =>
              (context) => {
                seen.push(
                  prompts.filter((prompt) =>
                    context.messages.some((message: Message) => said(message).includes(prompt)),
                  ),
                );

                return reply(text);
              };

            const run = async (mission: Pick<Mission, "id">, prompt: string, text: string) => {
              const after = threads.events.length;

              agent.script(answer(text));
              await threads.manager.send({
                type: "send-message",
                missionId: mission.id,
                prompt,
                model: fakeModel,
                effort: null,
                approvalMode: "auto",
                context: { mentions: [], attachmentIds: [] },
              });

              const status = await threads.ended(mission.id, after);
              assert.equal(status.status, "completed", status.message ?? undefined);

              return status.runId;
            };

            agent.script(answer("One."));
            const mission = await threads.start(projectId, agentAccountId, "auto", prompts[0]);
            const firstStatus = await threads.ended(mission.id);
            assert.equal(firstStatus.status, "completed", firstStatus.message ?? undefined);

            const second = await run(mission, prompts[1], "Two.");
            await run(mission, prompts[2], "Three.");

            await writeFile(path.join(checkout, "recipe.txt"), "flour\nsugar\n");
            await writeFile(path.join(checkout, "notes.txt"), "taste often\n");

            const replayed = async (missionId: string) =>
              withoutRewoundRuns((await database.threadReplay(missionId, 0)).events);

            const transcript = async (missionId: string) =>
              (await replayed(missionId)).flatMap((event) =>
                event.type === "message-start" ? [event.role] : [],
              );

            const startOf = async (runId: string, role: "user" | "assistant") => {
              const start = (await replayed(mission.id)).find(
                (event) =>
                  event.type === "message-start" && event.runId === runId && event.role === role,
              );

              assert.ok(start?.type === "message-start");

              return start.messageId;
            };

            const fork = async (messageId: string): Promise<Mission> => {
              for (;;) {
                const forked = await threads.manager.fork(mission.id, mission.id, messageId).then(
                  (created) => created,
                  (cause: unknown) => {
                    if (cause instanceof ThreadError && cause.message.includes("active run"))
                      return null;

                    throw cause;
                  },
                );

                if (forked) return forked;
                await new Promise((resolve) => setImmediate(resolve));
              }
            };

            const original = await database.threadSession(mission.id);
            const originalEvents = await replayed(mission.id);
            assert.ok(original);

            await assert.rejects(
              fork(await startOf(second, "user")),
              (cause: unknown) =>
                cause instanceof ThreadError &&
                cause.message === "Fork from one of the agent's responses.",
            );

            const forked = await fork(await startOf(second, "assistant"));
            const snapshot = await database.snapshot();
            const source = snapshot.missions.find((item) => item.id === mission.id);
            const copy = snapshot.missions.find((item) => item.id === forked.id);

            assert.ok(source && copy);
            assert.equal(copy.name, `Fork of ${source.name}`);
            assert.equal(copy.parentMissionId, null);
            assert.equal(copy.mode, "worktree");
            assert.equal(copy.agentAccountId, source.agentAccountId);
            assert.equal(copy.model, source.model);
            assert.equal(copy.approvalMode, source.approvalMode);
            assert.equal(copy.ownerBotId, source.ownerBotId);
            assert.deepEqual(
              snapshot.threads.find(({ id }) => id === forked.id)?.lastEndedRun?.endedAt,
              originalEvents.findLast(
                (event) =>
                  event.type === "run-status" &&
                  event.runId === second &&
                  event.status === "completed",
              )?.createdAt,
              "the fork has the result of the last run it copied",
            );

            assert.equal(snapshot.missions.length, 2, "the failed fork left no Mission behind");

            const [workspace] = copy.workspaces;
            assert.ok(workspace);
            assert.notEqual(workspace.workspacePath, checkout);
            assert.equal(workspace.branch, "main-2");
            assert.equal(
              await git(workspace.workspacePath, "rev-parse", "HEAD"),
              await git(checkout, "rev-parse", "HEAD"),
            );

            assert.equal(
              await readFile(path.join(workspace.workspacePath, "recipe.txt"), "utf8"),
              "flour\nsugar\n",
            );

            assert.equal(
              await readFile(path.join(workspace.workspacePath, "notes.txt"), "utf8"),
              "taste often\n",
            );

            assert.equal(await readFile(path.join(checkout, "notes.txt"), "utf8"), "taste often\n");
            assert.equal(
              await git(checkout, "status", "--porcelain"),
              "M recipe.txt\n?? notes.txt",
            );

            assert.deepEqual(await transcript(forked.id), [
              "user",
              "assistant",
              "user",
              "assistant",
            ]);

            assert.deepEqual(
              await replayed(mission.id),
              originalEvents,
              "the original transcript is untouched",
            );

            assert.deepEqual(await database.threadSession(mission.id), original);

            const branched = await database.threadSession(forked.id);
            assert.equal(branched?.sessionId, original.sessionId);
            assert.ok(
              branched?.resumeAt,
              "the fork continues the session from the kept checkpoint",
            );

            assert.equal(branched?.cwd, workspace.workspacePath);

            await run(forked, prompts[3], "Four.");
            assert.deepEqual(
              seen.at(-1),
              [prompts[0], prompts[1], prompts[3]],
              "the fork's agent knows the earlier turns and nothing after the forked message",
            );

            assert.notEqual(
              (await database.threadSession(forked.id))?.sessionId,
              original.sessionId,
            );

            await run(mission, prompts[4], "Five.");
            assert.deepEqual(
              seen.at(-1),
              [prompts[0], prompts[1], prompts[2], prompts[4]],
              "the original keeps its whole session",
            );

            assert.deepEqual(await transcript(forked.id), [
              "user",
              "assistant",
              "user",
              "assistant",
              "user",
              "assistant",
            ]);

            assert.equal((await transcript(mission.id)).length, 8);
            assert.deepEqual(threads.failures, []);
            assert.equal(agent.unanswered(), 0);

            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Fork copied the thread up to the response and branched the Chef session.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
