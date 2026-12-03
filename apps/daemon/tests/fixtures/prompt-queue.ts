import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import {
  defaultMissionLayout,
  type ApprovalMode,
  type ThreadEvent,
  type Mission,
} from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type FauxResponseStep,
  type Message,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { ThreadError } from "../../src/threads/errors";
import {
  act,
  bash,
  Threads,
  createPantry,
  failure,
  fauxModel,
  held,
  isolate,
  piAccounts,
  reply,
  said,
  scriptedPi,
} from "../controlled-pi";

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

// SAFETY: the bash call holds the turn open until the gate file exists, so a steer lands mid-run.
const gated = (gate: string) =>
  fauxAssistantMessage(
    [
      fauxText("Using npm."),
      fauxToolCall("bash", { command: `while [ ! -e '${gate}' ]; do sleep 0.02; done` }),
    ],
    { stopReason: "toolUse" },
  );

const observed =
  (seen: Message[][], text: string): FauxResponseStep =>
  (context) => {
    seen.push(structuredClone(context.messages));

    return reply(text);
  };

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-prompt-queue-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const filename = path.join(directory, "chef.sqlite");
        let database = await openDatabase(filename);

        await runPromise(
          attempt(() => database.setThreadSettings({ busyDelivery: "steer" })).pipe(
            Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie)),
          ),
        );

        database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            assert.deepEqual((await database.snapshot()).threadSettings, {
              busyDelivery: "steer",
            });

            const projectId = await database.createProject("Pantry", [repository]);
            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
            const threads = new Threads(database, dataDirectory, accounts);
            const { manager } = threads;

            const namedMissionWithFinishedRun = async (name: string): Promise<Mission> => {
              const mission: Mission = {
                id: randomUUID(),
                projectId,
                name,
                mode: "checkout",
                harnessId: "pi",
                agentAccountId,
                model: null,
                effort: null,
                approvalMode: "auto",
                workspaces: [],
                layout: defaultMissionLayout,
                lastActivityAt: new Date().toISOString(),
                lastReadAt: null,
                archivedAt: null,
                parentMissionId: null,
              };

              const runId = randomUUID();
              await database.beginThreadRun(mission, runId, "Seed", true, {
                mentions: [],
                attachmentIds: [],
              });

              await database.appendThreadEvent({
                missionId: mission.id,
                runId,
                type: "run-status",
                status: "completed",
                message: null,
              });

              return mission;
            };

            const message = (
              mission: Mission,
              prompt: string,
              approvalMode: ApprovalMode,
              delivery?: SendMessageCommand["delivery"],
            ): SendMessageCommand => ({
              type: "send-message",
              missionId: mission.id,
              prompt,
              model: fauxModel,
              effort: null,
              approvalMode,
              context: { mentions: [], attachmentIds: [] },
              delivery,
            });

            const queuedId = (missionId: string, prompt: string) =>
              manager
                .queues()
                .find((item) => item.missionId === missionId)!
                .prompts.find((item) => item.prompt === prompt)!.id;

            const assistantStarted = (missionId: string, after: number) =>
              threads.next(
                (event): event is MessageStart =>
                  event.type === "message-start" &&
                  event.role === "assistant" &&
                  event.missionId === missionId &&
                  threads.events.indexOf(event) >= after,
              );

            const kitchen = await namedMissionWithFinishedRun("Kitchen");
            const first = "Install the dependencies.";
            const second = "Run the tests.";
            const third = "Write the changelog.";
            const dropped = "Never sent.";

            pi.script(
              act(bash("install", "git status")),
              reply("Installed."),
              reply("Tested."),
              reply("Written."),
            );

            assert.equal(await manager.send(message(kitchen, first, "ask")), "started");
            const approval = await threads.approval("install");

            assert.equal(await manager.send(message(kitchen, second, "ask", "queue")), "queued");
            assert.equal(await manager.send(message(kitchen, third, "ask")), "queued");
            assert.equal(await manager.send(message(kitchen, dropped, "ask")), "queued");
            assert.deepEqual(threads.queued(kitchen.id), {
              paused: false,
              prompts: [second, third, dropped],
            });

            const droppedId = queuedId(kitchen.id, dropped);

            await manager.removeQueued(kitchen.id, droppedId);
            await assert.rejects(manager.removeQueued(kitchen.id, droppedId), ThreadError);
            assert.deepEqual(threads.queued(kitchen.id).prompts, [second, third]);

            await manager.respond(kitchen.id, approval.approvalId, "allow");
            await threads.until(() => threads.outcomes(kitchen.id).length === 3);

            assert.deepEqual(threads.outcomes(kitchen.id), ["completed", "completed", "completed"]);

            assert.deepEqual(threads.userPrompts(kitchen.id), [first, second, third]);
            assert.deepEqual(manager.queues(), []);

            const pantry = await namedMissionWithFinishedRun("Pantry");
            const holding = "Keep cooking.";
            const waiting = "After the stop.";
            const later = "After the resumed turn.";
            const firstHold = held();

            pi.script(firstHold.step);
            assert.equal(await manager.send(message(pantry, holding, "auto")), "started");
            await firstHold.reached;
            assert.equal(await manager.send(message(pantry, waiting, "auto")), "queued");
            assert.equal(await manager.send(message(pantry, later, "auto")), "queued");

            await manager.cancel(pantry.id);
            await threads.until(() => threads.queued(pantry.id).paused);

            assert.deepEqual(threads.outcomes(pantry.id), ["cancelled"]);
            assert.deepEqual(threads.queued(pantry.id), {
              paused: true,
              prompts: [waiting, later],
            });

            pi.script(reply("Picked up after the stop."));
            assert.equal(
              await manager.steerQueued(pantry.id, queuedId(pantry.id, waiting)),
              "started",
            );

            await threads.until(() => threads.outcomes(pantry.id).length === 2);

            assert.deepEqual(threads.outcomes(pantry.id), ["cancelled", "completed"]);
            assert.deepEqual(threads.queued(pantry.id), { paused: true, prompts: [later] });

            pi.script(reply("Resumed."));
            await manager.resumeQueued(pantry.id);
            await threads.until(() => threads.outcomes(pantry.id).length === 3);

            assert.deepEqual(threads.outcomes(pantry.id), ["cancelled", "completed", "completed"]);

            assert.deepEqual(threads.userPrompts(pantry.id), [holding, waiting, later]);
            assert.deepEqual(manager.queues(), []);

            const cleared = "Never sent after clearing.";
            const secondHold = held();

            pi.script(secondHold.step);
            assert.ok(
              ["started", "queued"].includes(await manager.send(message(pantry, holding, "auto"))),
              "A prompt sent while the previous run is still leaving the Mission starts or queues.",
            );

            await secondHold.reached;
            assert.equal(await manager.send(message(pantry, cleared, "auto")), "queued");
            await manager.cancel(pantry.id);
            await threads.until(() => threads.queued(pantry.id).paused);
            await manager.clearQueued(pantry.id);

            assert.deepEqual(manager.queues(), []);
            assert.deepEqual(threads.outcomes(pantry.id), [
              "cancelled",
              "completed",
              "completed",
              "cancelled",
            ]);

            const scullery = await namedMissionWithFinishedRun("Scullery");
            const afterFailure = "Waits after the failure.";

            pi.script(act(bash("check", "git status")), failure("Controlled failure."));
            assert.equal(await manager.send(message(scullery, "Check it.", "ask")), "started");
            const failingApproval = await threads.approval("check");

            assert.equal(await manager.send(message(scullery, afterFailure, "ask")), "queued");
            await manager.respond(scullery.id, failingApproval.approvalId, "allow");
            await threads.until(() => threads.queued(scullery.id).paused);

            assert.deepEqual(threads.outcomes(scullery.id), ["failed"]);
            assert.equal((await threads.ended(scullery.id)).message, "Controlled failure.");
            assert.deepEqual(threads.queued(scullery.id), {
              paused: true,
              prompts: [afterFailure],
            });

            await manager.clearQueued(scullery.id);

            const larder = await namedMissionWithFinishedRun("Larder");
            const steered: Message[][] = [];
            const firstGate = path.join(directory, "first-gate");

            pi.script(gated(firstGate), observed(steered, "Switched to pnpm."));
            assert.equal(
              await manager.send(message(larder, "Install the dependencies.", "auto")),
              "started",
            );

            await assistantStarted(larder.id, 0);
            assert.equal(
              await manager.send(message(larder, "Use pnpm.", "auto", "steer")),
              "steered",
            );

            await writeFile(firstGate, "");
            await threads.until(() => threads.outcomes(larder.id).length === 1);

            assert.deepEqual(threads.outcomes(larder.id), ["completed"]);
            assert.equal(
              said(steered[0]?.findLast((entry) => entry.role === "user")),
              "Use pnpm.",
              "Pi gave the model the steered prompt after the running tool.",
            );

            const steeredRun = threads.events.find(
              (event) =>
                event.missionId === larder.id &&
                event.type === "run-status" &&
                event.status === "running",
            )!.runId;

            assert.deepEqual(
              threads.events.flatMap((event) =>
                event.runId === steeredRun && event.type === "message-start" ? [event.role] : [],
              ),
              ["user", "assistant", "user", "assistant"],
            );

            const pulled: Message[][] = [];
            const secondGate = path.join(directory, "second-gate");
            const restarted = threads.events.length;
            const pulledPrompt = "Then run the tests.";

            pi.script(gated(secondGate), observed(pulled, "Tests ran."));
            const building = await manager.send(message(larder, "Build it.", "auto"));

            assert.ok(
              ["started", "queued"].includes(building),
              "A prompt sent while the previous run is still leaving the Mission starts or queues.",
            );

            await assistantStarted(larder.id, restarted);
            assert.equal(
              await manager.send(message(larder, pulledPrompt, "auto", "queue")),
              "queued",
            );

            assert.equal(
              await manager.steerQueued(larder.id, queuedId(larder.id, pulledPrompt)),
              "steered",
            );

            assert.deepEqual(manager.queues(), []);
            await writeFile(secondGate, "");
            await threads.until(() => threads.outcomes(larder.id).length === 2);

            assert.deepEqual(threads.outcomes(larder.id), ["completed", "completed"]);
            assert.equal(
              said(pulled[0]?.findLast((entry) => entry.role === "user")),
              pulledPrompt,
              "Pi gave the model the queued prompt pulled into the running turn.",
            );

            assert.deepEqual(threads.userPrompts(larder.id), [
              "Install the dependencies.",
              "Use pnpm.",
              "Build it.",
              pulledPrompt,
            ]);

            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Queued prompts ran in order, paused on stop and failure, and steered prompts reached Pi.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
