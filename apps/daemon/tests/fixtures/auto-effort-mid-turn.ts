import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { EffortChangeReason, type EffortLevel, type ThreadEvent } from "@chef/domain";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  createPantry,
  isolate,
  agentAccounts,
  reply,
  scriptedAgent,
  Threads,
} from "../controlled-agent";
import { assistantMessage, text, toolCall } from "../fake-agent/model";

type EffortChanged = Extract<ThreadEvent, { type: "effort-changed" }>;

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

interface ModelRequest {
  readonly model: string;
  readonly reasoning: string | undefined;
}

const levelByTrigger: Record<EffortChangeReason, EffortLevel> = {
  initial: "medium",
  "tool-failures": "xhigh",
  steer: "high",
  agent: "high",
};

const decodeState = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      progress: Schema.optional(Schema.Struct({ reason: EffortChangeReason })),
    }),
  ),
);

function agentWithJudge() {
  const requests: ModelRequest[] = [];
  const judged: string[] = [];

  const agent = scriptedAgent(
    undefined,
    [{ id: "cached", reasoning: true }, { id: "judge-mini" }],
    (_context, options, _state, model) => {
      requests.push({ model: model.id, reasoning: options.reasoning });
    },
    (prompt) => {
      const reason =
        decodeState(prompt.slice(prompt.indexOf("{"), prompt.lastIndexOf("}") + 1)).progress
          ?.reason ?? "initial";

      judged.push(reason);

      return levelByTrigger[reason];
    },
  );

  return { ...agent, requests, judged };
}

const toolCallHeldUntil = (id: string, gate: string) =>
  assistantMessage(
    [
      text("Checking the scheduler."),
      toolCall("bash", { command: `while [ ! -e '${gate}' ]; do sleep 0.02; done` }, { id }),
    ],
    { stopReason: "toolUse" },
  );

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-auto-effort-")))),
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
            const agent = agentWithJudge();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            await accounts.setDefault(agentAccountId, "opencode/cached", null, false);

            const threads = new Threads(database, dataDirectory, accounts);
            const { manager } = threads;

            const start = (model: string, prompt: string) =>
              manager.start({
                type: "start-mission",
                projectId,
                agentAccountId,
                model,
                effort: null,
                effortAuto: true,
                approvalMode: "auto",
                mode: "checkout",
                prompt,
                context: { mentions: [], attachmentIds: [] },
              });

            const efforts = (missionId: string) =>
              threads.events.flatMap((event) =>
                event.type === "effort-changed" && event.missionId === missionId
                  ? [`${event.reason}:${event.previous ?? "none"}->${event.effort}`]
                  : [],
              );

            const changed = (missionId: string, reason: EffortChanged["reason"]) =>
              threads.next(
                (event): event is EffortChanged =>
                  event.type === "effort-changed" &&
                  event.missionId === missionId &&
                  event.reason === reason,
              );

            const classifierCosts = (missionId: string) =>
              threads.events.filter(
                (event) =>
                  event.type === "run-usage" &&
                  event.phase === "metadata" &&
                  event.missionId === missionId &&
                  event.report?.models.some((model) => model.model === "opencode/judge-mini"),
              ).length;

            const runs = (missionId: string) =>
              new Set(
                threads.events.flatMap((event) =>
                  event.type === "run-status" && event.missionId === missionId ? [event.runId] : [],
                ),
              ).size;

            const failing = (prefix: string) =>
              act(
                bash(`${prefix}-1`, "exit 1"),
                bash(`${prefix}-2`, "exit 2"),
                bash(`${prefix}-3`, "exit 3"),
              );

            const failuresGate = path.join(directory, "failures-gate");

            agent.script(
              failing("flaky"),
              toolCallHeldUntil("wait", failuresGate),
              reply("Found the race."),
            );

            const flaky = await start("opencode/cached", "Fix the flaky scheduler test.");

            await changed(flaky.id, "tool-failures");

            await writeFile(failuresGate, "");
            await threads.completed(flaky);

            assert.deepEqual(efforts(flaky.id), [
              "initial:none->medium",
              "tool-failures:medium->xhigh",
            ]);

            assert.deepEqual(
              agent.requests.map(({ model, reasoning }) => [model, reasoning]),
              [
                ["cached", "medium"],
                ["cached", "medium"],
                ["cached", "xhigh"],
              ],
              "The running turn's next model request took the new level; the turn was never restarted.",
            );

            assert.equal(runs(flaky.id), 1);
            assert.deepEqual(agent.judged, ["initial", "tool-failures"]);
            assert.equal(classifierCosts(flaky.id), 2);

            agent.requests.length = 0;
            agent.judged.length = 0;

            const steerGate = path.join(directory, "steer-gate");
            const steering = "It only fails under load in CI, so find the race.";

            agent.script(
              toolCallHeldUntil("hold", steerGate),
              reply("Looking at the scheduler lock."),
            );

            const steered = await start("opencode/cached", "Make the scheduler test pass.");

            await threads.next(
              (event): event is MessageStart =>
                event.type === "message-start" &&
                event.role === "assistant" &&
                event.missionId === steered.id,
            );

            assert.equal(
              await manager.send({
                type: "send-message",
                missionId: steered.id,
                prompt: steering,
                model: "opencode/cached",
                effort: null,
                effortAuto: true,
                approvalMode: "auto",
                context: { mentions: [], attachmentIds: [] },
              }),
              "steered",
            );

            await changed(steered.id, "steer");
            await writeFile(steerGate, "");
            await threads.completed(steered);

            assert.deepEqual(
              agent.requests.map(({ reasoning }) => reasoning),
              ["medium", "high"],
            );

            assert.deepEqual(agent.judged, ["initial", "steer"]);
            assert.deepEqual(efforts(steered.id), ["initial:none->medium", "steer:medium->high"]);
            assert.equal(runs(steered.id), 1);

            agent.requests.length = 0;
            agent.judged.length = 0;

            agent.script(
              act(
                toolCall("set_effort", {
                  direction: "raise",
                  reason: "The race needs a deeper look.",
                }),
              ),
              reply("Found the race."),
            );

            const raising = await start("opencode/cached", "Fix the flaky scheduler test.");

            await threads.completed(raising);

            assert.deepEqual(efforts(raising.id), ["initial:none->medium", "agent:medium->high"]);
            assert.equal(
              threads.events.findLast(
                (event): event is EffortChanged =>
                  event.type === "effort-changed" && event.missionId === raising.id,
              )?.note,
              "The race needs a deeper look.",
            );

            assert.deepEqual(
              agent.requests.map(({ reasoning }) => reasoning),
              ["medium", "high"],
              "The agent asked Auto to raise its effort, and the running turn's next request took the new level.",
            );

            assert.deepEqual(agent.judged, ["initial", "agent"]);

            assert.equal(agent.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Auto re-judged running turns on a failure streak and a steer, and let the agent set its own and its child's effort.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
