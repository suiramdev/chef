import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { EffortChangeReason, type EffortLevel, type ThreadEvent } from "@chef/domain";
import {
  createFauxCore,
  createProvider,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type ClassifierContext,
  type ClassifierModel,
  type ClassifierResult,
  type FauxResponseStep,
  type Model,
} from "@earendil-works/pi-ai";
import { Effect, Option, Schema } from "effect";

import { attempt, runPromise } from "../../src/errors";
import {
  act,
  bash,
  createPantry,
  isolate,
  piAccounts,
  reply,
  said,
  Threads,
} from "../controlled-pi";

type EffortChanged = Extract<ThreadEvent, { type: "effort-changed" }>;

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

interface ModelRequest {
  readonly model: string;
  readonly reasoning: string | undefined;
}

const usage = {
  input: 10,
  output: 1,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 11,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.0001 },
};

const levelByTrigger: Record<EffortChangeReason, EffortLevel> = {
  initial: "medium",
  "tool-failures": "xhigh",
  steer: "high",
  agent: "high",
};

const decodeProgress = Schema.decodeUnknownOption(Schema.Struct({ reason: EffortChangeReason }));

const reasonOf = (context: ClassifierContext): EffortChangeReason =>
  Option.match(decodeProgress(context.state.progress), {
    onNone: () => "initial",
    onSome: ({ reason }) => reason,
  });

function fauxAccountWithClassifier() {
  const requests: ModelRequest[] = [];
  const judged: string[] = [];
  const steps: FauxResponseStep[] = [];

  const core = createFauxCore({
    api: "openai-responses",
    provider: "faux",
    models: [
      { id: "cached", reasoning: true },
      { id: "plain", reasoning: true },
    ],
    tokenSize: { min: 100_000, max: 100_000 },
  });

  const chat = core.models.map((model): Model<"openai-responses"> => {
    const reasoning: Model<"openai-responses"> = {
      ...model,
      api: "openai-responses",
      thinkingLevelMap: { xhigh: "xhigh" },
    };

    return model.id === "cached"
      ? { ...reasoning, compat: { supportsMidConvoEffort: true } }
      : reasoning;
  });

  const judge: ClassifierModel<"typesafe-system-one"> = {
    type: "classifier",
    id: "judge",
    name: "Judge",
    api: "typesafe-system-one",
    provider: "faux",
    baseUrl: "http://127.0.0.1:9",
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8192,
  };

  const route: FauxResponseStep = (context, options, state, model) => {
    core.appendResponses([route]);

    if (context.messages.some((message) => said(message).includes("CHEF_TITLE_REQUEST")))
      return act(fauxToolCall("submit_result", { title: "Scheduler", branch: "scheduler" }));

    requests.push({ model: model.id, reasoning: options?.reasoning });

    const step = steps.shift();

    if (!step) throw new Error("Pi asked for a response the test never scripted.");

    return step instanceof Function ? step(context, options, state, model) : step;
  };

  core.setResponses(Array.from({ length: 4 }, () => route));

  const provider = createProvider({
    id: "faux",
    auth: { apiKey: { name: "Faux", resolve: async () => ({ auth: {} }) } },
    models: [...chat, judge],
    api: { stream: core.stream, streamSimple: core.streamSimple },
    classifiers: {
      "typesafe-system-one": {
        classify: async (model, context): Promise<ClassifierResult> => {
          const reason = reasonOf(context);

          judged.push(reason);

          return {
            api: model.api,
            provider: model.provider,
            model: model.id,
            answers: {
              effort: {
                type: "choice",
                choice: levelByTrigger[reason],
                probabilities: {},
                confidence: 1,
              },
            },
            stopReason: "stop",
            usage,
            timestamp: Date.now(),
          };
        },
      },
    },
  });

  return {
    provider,
    requests,
    judged,
    script: (...added: FauxResponseStep[]) => steps.push(...added),
    unanswered: () => steps.length,
  };
}

const toolCallHeldUntil = (id: string, gate: string) =>
  fauxAssistantMessage(
    [
      fauxText("Checking the scheduler."),
      fauxToolCall("bash", { command: `while [ ! -e '${gate}' ]; do sleep 0.02; done` }, { id }),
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
            const pi = fauxAccountWithClassifier();
            const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);

            await accounts.setDefault(agentAccountId, "faux/cached", null, false);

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
                  event.report?.models.some((model) => model.model === "faux/judge"),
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

            pi.script(
              failing("flaky"),
              toolCallHeldUntil("wait", failuresGate),
              reply("Found the race."),
            );

            const flaky = await start("faux/cached", "Fix the flaky scheduler test.");

            await changed(flaky.id, "tool-failures");

            await writeFile(failuresGate, "");
            await threads.completed(flaky);

            assert.deepEqual(efforts(flaky.id), [
              "initial:none->medium",
              "tool-failures:medium->xhigh",
            ]);

            assert.deepEqual(
              pi.requests.map(({ model, reasoning }) => [model, reasoning]),
              [
                ["cached", "medium"],
                ["cached", "medium"],
                ["cached", "xhigh"],
              ],
              "The running turn's next model request took the new level; the turn was never restarted.",
            );

            assert.equal(runs(flaky.id), 1);
            assert.deepEqual(pi.judged, ["initial", "tool-failures"]);
            assert.equal(classifierCosts(flaky.id), 2);

            pi.requests.length = 0;
            pi.judged.length = 0;

            const steerGate = path.join(directory, "steer-gate");
            const steering = "It only fails under load in CI, so find the race.";

            pi.script(
              toolCallHeldUntil("hold", steerGate),
              reply("Looking at the scheduler lock."),
            );

            const steered = await start("faux/cached", "Make the scheduler test pass.");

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
                model: "faux/cached",
                effort: null,
                effortAuto: true,
                approvalMode: "auto",
                context: { mentions: [], attachmentIds: [] },
                delivery: "steer",
              }),
              "steered",
            );

            await changed(steered.id, "steer");
            await writeFile(steerGate, "");
            await threads.completed(steered);

            assert.deepEqual(
              pi.requests.map(({ reasoning }) => reasoning),
              ["medium", "high"],
            );

            assert.deepEqual(pi.judged, ["initial", "steer"]);
            assert.deepEqual(efforts(steered.id), ["initial:none->medium", "steer:medium->high"]);
            assert.equal(runs(steered.id), 1);

            pi.requests.length = 0;
            pi.judged.length = 0;

            pi.script(failing("plain"), reply("Fixed."));

            const plain = await start("faux/plain", "Fix the flaky scheduler test.");

            await threads.completed(plain);

            assert.deepEqual(efforts(plain.id), ["initial:none->medium"]);
            assert.deepEqual(
              pi.requests.map(({ model, reasoning }) => [model, reasoning]),
              [
                ["plain", "medium"],
                ["plain", "medium"],
              ],
            );

            assert.deepEqual(pi.judged, ["initial"]);

            pi.requests.length = 0;
            pi.judged.length = 0;

            pi.script(
              act(
                fauxToolCall("set_effort", {
                  direction: "raise",
                  reason: "The race needs a deeper look.",
                }),
              ),
              reply("Found the race."),
            );

            const raising = await start("faux/cached", "Fix the flaky scheduler test.");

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
              pi.requests.map(({ reasoning }) => reasoning),
              ["medium", "high"],
              "The agent asked Auto to raise its effort, and the running turn's next request took the new level.",
            );

            assert.deepEqual(pi.judged, ["initial", "agent"]);

            pi.requests.length = 0;
            pi.judged.length = 0;

            pi.script(
              act(
                fauxToolCall("delegate", {
                  task: "Count the jars in the pantry.",
                  tools: ["Read"],
                  effort: "high",
                }),
              ),
              reply("Three jars."),
              reply("The child counted three jars."),
            );

            const delegating = await start("faux/cached", "Take stock of the pantry.");

            await threads.until(() => threads.outcomes(delegating.id).length === 2);

            assert.deepEqual(threads.outcomes(delegating.id), ["completed", "completed"]);

            assert.deepEqual(efforts(delegating.id), ["initial:none->medium", "agent:none->high"]);
            assert.deepEqual(
              pi.requests.map(({ reasoning }) => reasoning),
              ["medium", "high", "medium"],
              "The child run started at the level its parent chose; the parent kept its own.",
            );

            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Auto re-judged running turns on a failure streak and a steer, left a cache-losing model's turn alone, and let the agent set its own and its child's effort.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
