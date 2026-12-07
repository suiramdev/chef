import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import {
  contentText,
  fauxToolCall,
  type Context,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  createPantry,
  fauxModel,
  isolate,
  piAccounts,
  reply,
  scriptedPi,
  Threads,
} from "../controlled-pi";

type TasksUpdated = Extract<ThreadEvent, { type: "tasks-updated" }>;

const results = (context: Context) =>
  context.messages.flatMap((message) =>
    message.role === "toolResult"
      ? [{ id: message.toolCallId, text: contentText(message.content), isError: message.isError }]
      : [],
  );

const plan = [
  { title: "Read the pantry", status: "done" },
  { title: "Fix the hinge", status: "in-progress" },
  { title: "Label the shelves", status: "pending" },
] as const;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-agent-tasks-")))),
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
            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
            const threads = new Threads(database, dataDirectory, accounts, {
              answered: new Set(),
            });

            let seen: ReturnType<typeof results> = [];
            const route: FauxResponseStep = (context) => {
              seen = results(context);

              if (seen.length === 0)
                return act(fauxToolCall("update_tasks", { tasks: plan }, { id: "plan" }));

              if (seen.length === 1)
                return act(
                  fauxToolCall(
                    "update_tasks",
                    { tasks: [{ title: "Fix the hinge", status: "started" }] },
                    { id: "invalid" },
                  ),
                );

              if (seen.length === 2)
                return act(fauxToolCall("update_tasks", { tasks: [] }, { id: "cleared" }));

              return reply("Done.");
            };

            pi.script(route, route, route, route);

            const mission = await threads.manager.start({
              type: "start-mission",
              projectId,
              agentAccountId,
              model: fauxModel,
              effort: "low",
              effortAuto: false,
              approvalMode: "ask",
              mode: "checkout",
              prompt: "Fix the pantry in steps.",
              context: { mentions: [], attachmentIds: [] },
            });

            await threads.completed(mission);

            assert.deepEqual(
              seen.map(({ id, isError }) => [id, isError]),
              [
                ["plan", false],
                ["invalid", true],
                ["cleared", false],
              ],
              "a valid list is shown, an invalid one is refused, and an empty one clears it",
            );

            const updates = threads.events.filter(
              (event): event is TasksUpdated => event.type === "tasks-updated",
            );

            assert.deepEqual(
              updates.map((event) => event.tasks),
              [plan, []],
              "the thread records each list the agent sent, whole",
            );

            assert.equal(
              threads.events.some((event) => event.type === "approval-requested"),
              false,
              "update_tasks never waits for approval, even in ask mode",
            );

            const saved = (await database.threadReplay(mission.id, 0)).events.filter(
              (event) => event.type === "tasks-updated",
            );

            assert.equal(saved.length, 2, "the lists are saved with the thread");
            assert.deepEqual(threads.failures, []);

            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        console.log("agent tasks: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
