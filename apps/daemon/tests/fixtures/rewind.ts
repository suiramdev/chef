import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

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

const prompts = ["Taste one.", "Taste two.", "Taste three.", "Taste four."] as const;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-rewind-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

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

            // SAFETY: each answer records which of the test's prompts the model saw, so a rewound turn that still reached the model shows up here.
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

            const first = firstStatus.runId;
            const second = await run(mission, prompts[1], "Two.");
            const third = await run(mission, prompts[2], "Three.");

            // SAFETY: a run releases its thread just after its final status is published, so a rewind right after it may still find the thread busy.
            const rewind = async (messageId: string): Promise<void> => {
              for (;;) {
                const busy = await threads.manager.rewind(mission.id, mission.id, messageId).then(
                  () => false,
                  (cause: unknown) => {
                    if (cause instanceof ThreadError && cause.message.includes("active run"))
                      return true;

                    throw cause;
                  },
                );

                if (!busy) return;
                await new Promise((resolve) => setImmediate(resolve));
              }
            };

            const endedRun = async () => {
              const { threads: stored } = await database.snapshot();

              return stored.find(({ id }) => id === mission.id)?.lastEndedRun;
            };

            const replayed = async () => (await database.threadReplay(mission.id, 0)).events;
            const messages = async () =>
              withoutRewoundRuns(await replayed()).flatMap((event) =>
                event.type === "message-start" ? [event.role] : [],
              );

            const startOf = async (runId: string, role: "user" | "assistant") => {
              const start = (await replayed()).find(
                (event) =>
                  event.type === "message-start" && event.runId === runId && event.role === role,
              );

              assert.ok(start?.type === "message-start");

              return start.messageId;
            };

            const original = await database.threadSession(mission.id);
            assert.ok(original);
            assert.equal(original.resumeAt, null);
            const secondEnd = (await replayed()).find(
              (event) =>
                event.type === "run-status" &&
                event.runId === second &&
                event.status === "completed",
            );

            const published = threads.snapshots;

            await rewind(await startOf(second, "assistant"));
            assert.deepEqual(await endedRun(), {
              status: "completed",
              endedAt: secondEnd?.createdAt,
            });

            assert.ok(threads.snapshots > published, "a rewind publishes the run that is now last");

            await assert.rejects(
              rewind(await startOf(third, "assistant")),
              (cause: unknown) =>
                cause instanceof ThreadError &&
                cause.message === "This message is no longer part of the thread.",
            );

            const kept = await database.threadSession(mission.id);
            assert.equal(kept?.sessionId, original.sessionId);
            assert.ok(kept?.resumeAt, "rewinding keeps the session at the kept run's checkpoint");
            assert.equal((await messages()).length, 4);

            const forked = await run(mission, prompts[3], "Four.");
            const resumed = await database.threadSession(mission.id);
            assert.notEqual(resumed?.sessionId, original.sessionId, "Chef branched the session");
            assert.equal(resumed?.resumeAt, null);
            assert.equal((await messages()).length, 6);
            assert.deepEqual(
              (await database.recentMessages(mission.id)).map(({ role, text }) => [role, text]),
              [
                ["user", prompts[0]],
                ["assistant", "One."],
                ["user", prompts[1]],
                ["assistant", "Two."],
                ["user", prompts[3]],
                ["assistant", "Four."],
              ],
              "recent messages leave out the rewound turn",
            );

            assert.deepEqual(
              seen.at(-1),
              [prompts[0], prompts[1], prompts[3]],
              "the model no longer sees the rewound turn",
            );

            await assert.rejects(
              rewind(await startOf(forked, "assistant")),
              (cause: unknown) =>
                cause instanceof ThreadError &&
                cause.message === "Nothing follows this message to rewind.",
            );

            await rewind(await startOf(first, "user"));
            assert.equal(await database.threadSession(mission.id), null);
            assert.deepEqual(await messages(), []);
            assert.equal(await endedRun(), null, "no run is left");

            const rewound = threads.events.filter((event) => event.type === "thread-rewound");
            assert.equal(rewound.length, 2);
            assert.deepEqual(threads.failures, []);
            assert.equal(agent.unanswered(), 0);

            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write("Rewind truncated the thread and branched the Chef session.\n");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
