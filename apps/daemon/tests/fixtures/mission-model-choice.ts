import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { Mission, ThreadEvent } from "@chef/domain";
import { type Context, contentText, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  fauxModel,
  isolate,
  piAccounts,
  reply,
  routeScriptedSteps,
  said,
  terminal,
  Threads,
  type RunStatus,
} from "../controlled-pi";
import { starterAgents } from "./starter-agents";

type Args = {
  readonly prompt?: string;
  readonly projectId?: string | null;
  readonly owner?: string | null;
  readonly agent?: string;
  readonly note?: string;
  readonly model?: string;
  readonly effort?: string;
};

type Call = readonly [id: string, tool: string, args: Args];

type Turn = {
  readonly prompt: string;
  readonly calls: ReadonlyArray<Call>;
  readonly done: string | null;
};

type Result = { readonly text: string; readonly isError: boolean };

type Sent = {
  readonly speaker: string;
  readonly model: string;
  readonly reasoning: string | null;
};

const strong = "faux/m2";

const reviewerInstructions = "Always sign off as the pantry reviewer.";

const systemOf = (context: Context) => {
  const sections = new Map<string, string | null>();

  for (const message of context.messages)
    if (message.role === "system")
      for (const [name, text] of Object.entries(message.sections ?? {})) sections.set(name, text);

  return JSON.stringify([...sections.values()]);
};

const speakerOf = (context: Context) =>
  ["Dev", "Reviewer"].find((name) => systemOf(context).includes(`You are ${name}, `)) ?? "Pi";

const promptOf = (context: Context) =>
  said(context.messages.findLast((message) => message.role === "user"));

const toolResults = (context: Context) =>
  context.messages
    .slice(context.messages.findLastIndex((message) => message.role === "user"))
    .flatMap((message): Array<readonly [string, Result]> =>
      message.role === "toolResult"
        ? [[message.toolCallId, { text: contentText(message.content), isError: message.isError }]]
        : [],
    );

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-mission-model-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const database = await openDatabase(path.join(directory, "chef.sqlite"));
        const bots = new Bots(database);
        await bots.seed(starterAgents());
        const projectId = await database.createProject("Pantry", []);
        const seeded = (await database.snapshot()).bots;
        const dev = seeded.find((bot) => bot.name === "Dev");
        const reviewer = seeded.find((bot) => bot.name === "Reviewer");

        assert.ok(dev && reviewer);
        assert.equal(dev.model, null, "Dev runs on the account default model");
        await bots.update(reviewer.id, {
          model: strong,
          effort: "low",
          instructions: reviewerInstructions,
        });

        const turns: Turn[] = [];
        const results = new Map<string, Result>();
        const requests = new Map<string, Sent>();
        const instructed = new Set<string>();

        const faux = fauxProvider({
          provider: "faux",
          models: [{ id: "m1" }, { id: "m2", reasoning: true }],
          tokenSize: { min: 100_000, max: 100_000 },
        });

        const route = (context: Context) => {
          const prompt = promptOf(context);
          const turn = turns.find((item) => prompt.includes(item.prompt));

          assert.ok(turn, `Pi answered a scripted turn, not ${prompt.slice(0, 200)}`);

          const answered = toolResults(context);

          for (const [callId, result] of answered) results.set(callId, result);

          const next = turn.calls[answered.length];

          assert.ok(next || turn.done !== null, "a hand-off ends its turn");

          return next
            ? act(fauxToolCall(next[1], next[2], { id: next[0] }))
            : reply(turn.done ?? "");
        };

        const pi = {
          provider: faux.provider,
          ...routeScriptedSteps(faux, (context, options, _state, model) => {
            const turn = turns.find((item) => promptOf(context).includes(item.prompt));

            if (turn && systemOf(context).includes(reviewerInstructions))
              instructed.add(turn.prompt);

            if (turn && !requests.has(turn.prompt))
              requests.set(turn.prompt, {
                speaker: speakerOf(context),
                model: `${model.provider}/${model.id}`,
                reasoning: options?.reasoning ?? null,
              });
          }),
        };

        const script = (...added: Turn[]) => {
          turns.push(...added);
          pi.script(
            ...added.flatMap((turn) =>
              Array.from({ length: turn.calls.length + (turn.done === null ? 0 : 1) }, () => route),
            ),
          );
        };

        const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
        const threads = new Threads(database, dataDirectory, accounts, {
          reportTiming: { groupingMs: 3_600_000, waitingMs: 3_600_000 },
        });

        const missions = async () => (await database.snapshot()).missions;
        const byId = async (id: string) => {
          const found = (await missions()).find((mission) => mission.id === id);

          assert.ok(found, `Mission ${id} exists.`);

          return found;
        };

        const started = async (callId: string) => {
          const result = results.get(callId);

          assert.equal(result?.isError, false, result?.text);
          const mission = await byId(JSON.parse(result!.text).id);

          await threads.completed(mission);

          return byId(mission.id);
        };

        const settings = (mission: Mission) => ({
          ownerBotId: mission.ownerBotId,
          model: mission.model,
          effort: mission.effort,
          effortAuto: mission.effortAuto,
        });

        const refused = (callId: string, pattern: RegExp) => {
          const result = results.get(callId);

          assert.equal(result?.isError, true, `${callId} is refused`);
          assert.match(result!.text, pattern, callId);
        };

        const chatEnded = (threadId: string) =>
          threads.next(
            (event): event is RunStatus =>
              event.type === "run-status" &&
              terminal.has(event.status) &&
              threads.threadOf.get(event.runId) === threadId,
          );

        {
          const prompts = {
            plain: "Label the jars.",
            model: "Sort the spices.",
            effort: "Review the spice rack.",
            both: "Write the shopping list.",
          };

          const chatTurn: Turn = {
            prompt: "Split the pantry work.",
            calls: [
              ["plain", "create_mission", { prompt: prompts.plain, projectId, owner: "Reviewer" }],
              ["model", "create_mission", { prompt: prompts.model, projectId, model: strong }],
              [
                "effort",
                "create_mission",
                { prompt: prompts.effort, projectId, owner: "Reviewer", effort: "high" },
              ],
              [
                "both",
                "create_mission",
                {
                  prompt: prompts.both,
                  projectId: null,
                  owner: null,
                  model: strong,
                  effort: "medium",
                },
              ],
              [
                "unknown-model",
                "create_mission",
                { prompt: "Never.", projectId, model: "faux/m9" },
              ],
              ["bare-model", "create_mission", { prompt: "Never.", projectId, model: "m2" }],
              ["no-levels", "create_mission", { prompt: "Never.", projectId, effort: "high" }],
              [
                "unsupported",
                "create_mission",
                { prompt: "Never.", projectId, model: strong, effort: "max" },
              ],
              [
                "auto",
                "create_mission",
                { prompt: "Never.", projectId, model: strong, effort: "auto" },
              ],
              ["bad-effort", "create_mission", { prompt: "Never.", projectId, effort: "extreme" }],
            ],
            done: "Started.",
          };

          script(
            chatTurn,
            ...Object.values(prompts).map((prompt) => ({ prompt, calls: [], done: "On it." })),
          );

          const chat = await threads.manager.sendToAgent({
            type: "send-agent-message",
            botId: dev.id,
            prompt: chatTurn.prompt,
            context: { mentions: [], attachmentIds: [] },
          });

          assert.equal((await chatEnded(chat.threadId)).status, "completed");

          const plain = await started("plain");
          const model = await started("model");
          const effort = await started("effort");
          const both = await started("both");

          assert.deepEqual(
            settings(plain),
            { ownerBotId: reviewer.id, model: null, effort: null, effortAuto: false },
            "without model or effort the Mission leaves them to its owner",
          );

          assert.deepEqual(
            requests.get(prompts.plain),
            { speaker: "Reviewer", model: strong, reasoning: "low" },
            "the owner's model and effort apply",
          );

          assert.deepEqual(settings(model), {
            ownerBotId: dev.id,
            model: strong,
            effort: null,
            effortAuto: false,
          });

          assert.deepEqual(
            [requests.get(prompts.model)?.speaker, requests.get(prompts.model)?.model],
            ["Dev", strong],
            "model alone runs the Mission on it instead of the account default",
          );

          assert.deepEqual(settings(effort), {
            ownerBotId: reviewer.id,
            model: null,
            effort: "high",
            effortAuto: false,
          });

          assert.deepEqual(
            requests.get(prompts.effort),
            { speaker: "Reviewer", model: strong, reasoning: "high" },
            "effort alone wins over the owner's effort, on the owner's model",
          );

          assert.ok(instructed.has(prompts.effort), "the owner keeps its instructions");

          assert.deepEqual(settings(both), {
            ownerBotId: null,
            model: strong,
            effort: "medium",
            effortAuto: false,
          });

          assert.deepEqual(
            requests.get(prompts.both),
            { speaker: "Pi", model: strong, reasoning: "medium" },
            "model and effort apply to a Mission with no agent",
          );

          refused("unknown-model", /faux\/m9 isn't available.*faux\/m1.*faux\/m2/);
          refused("bare-model", /m2 isn't available.*faux\/m1.*faux\/m2/);
          refused("no-levels", new RegExp(`${fauxModel} has no effort levels`));
          refused("unsupported", /faux\/m2 doesn't support max effort.*off.*high/);
          refused("auto", /Auto effort needs a classifier model/);
          refused("bad-effort", /extreme|effort/);
          assert.equal((await missions()).length, 4, "the refused calls started nothing");
        }

        {
          const prompts = { effort: "Oil the hinge.", model: "Sweep the floor." };
          const parentTurn: Turn = {
            prompt: "Plan the hinge work.",
            calls: [
              ["parent-effort", "create_mission", { prompt: prompts.effort, effort: "high" }],
              ["parent-model", "create_mission", { prompt: prompts.model, model: fauxModel }],
              [
                "parent-no-levels",
                "create_mission",
                { prompt: "Never.", model: fauxModel, effort: "low" },
              ],
            ],
            done: "Planned.",
          };

          script(
            parentTurn,
            ...Object.values(prompts).map((prompt) => ({ prompt, calls: [], done: "On it." })),
          );

          const before = (await missions()).length;
          const parent = await threads.manager.start({
            type: "start-mission",
            projectId,
            agentAccountId,
            model: strong,
            effort: "low",
            approvalMode: "auto",
            mode: "checkout",
            prompt: parentTurn.prompt,
            context: { mentions: [], attachmentIds: [] },
            ownerBotId: dev.id,
          });

          await threads.completed(parent);

          const effort = await started("parent-effort");
          const model = await started("parent-model");

          assert.deepEqual(
            settings(effort),
            { ownerBotId: dev.id, model: strong, effort: "high", effortAuto: false },
            "effort alone keeps the parent's model",
          );

          assert.deepEqual(requests.get(prompts.effort)?.reasoning, "high");
          assert.deepEqual(
            settings(model),
            { ownerBotId: dev.id, model: fauxModel, effort: null, effortAuto: false },
            "model alone drops the parent's effort for the model's default",
          );

          assert.equal(requests.get(prompts.model)?.model, fauxModel);
          refused("parent-no-levels", new RegExp(`${fauxModel} has no effort levels`));
          assert.equal((await missions()).length, before + 3);
        }

        {
          const note = "The shelves are half sorted; finish the top row.";
          const back = "Top row done; check the labels.";
          const devTurn: Turn = {
            prompt: "Sort the shelves.",
            calls: [
              ["hand-unsupported", "hand_off_mission", { agent: "Reviewer", note, effort: "max" }],
              ["hand-unknown", "hand_off_mission", { agent: "Reviewer", note, model: "faux/m9" }],
              ["hand-effort", "hand_off_mission", { agent: "Reviewer", note, effort: "high" }],
            ],
            done: null,
          };

          const reviewerTurn: Turn = {
            prompt: note,
            calls: [
              ["hand-model", "hand_off_mission", { agent: "Dev", note: back, model: fauxModel }],
            ],
            done: null,
          };

          script(devTurn, reviewerTurn, { prompt: back, calls: [], done: "Labels checked." });

          const mission = await threads.manager.start({
            type: "start-mission",
            projectId,
            agentAccountId,
            model: null,
            effort: null,
            approvalMode: "auto",
            mode: "checkout",
            prompt: devTurn.prompt,
            context: { mentions: [], attachmentIds: [] },
            ownerBotId: dev.id,
          });

          await threads.settle(async () => threads.outcomes(mission.id).length >= 3);
          assert.deepEqual(threads.outcomes(mission.id), ["completed", "completed", "completed"]);

          const handedOff = (callId: string) =>
            threads.events.findLast(
              (event): event is Extract<ThreadEvent, { type: "tool-activity" }> =>
                event.type === "tool-activity" &&
                event.callId === callId &&
                event.status === "completed",
            )?.output ?? "";

          refused("hand-unsupported", /faux\/m2 doesn't support max effort/);
          refused("hand-unknown", /faux\/m9 isn't available/);
          assert.match(handedOff("hand-effort"), /at high effort from now on/);
          assert.match(handedOff("hand-model"), /^Dev owns /);

          const changes = threads.events.filter(
            (event): event is Extract<ThreadEvent, { type: "owner-changed" }> =>
              event.type === "owner-changed" &&
              event.changedMissionId === mission.id &&
              event.missionId === mission.id,
          );

          assert.deepEqual(
            changes.map((event) => event.to?.name),
            ["Reviewer", "Dev"],
            "the refused hand-offs changed nothing",
          );

          assert.deepEqual(
            requests.get(note),
            { speaker: "Reviewer", model: strong, reasoning: "high" },
            "the new owner runs at the handed-off effort, on its own model, as itself",
          );

          assert.ok(instructed.has(note), "the new owner keeps its instructions");

          assert.deepEqual(
            [requests.get(back)?.speaker, requests.get(back)?.model, requests.get(back)?.reasoning],
            ["Dev", fauxModel, null],
            "a handed-off model replaces the Mission's effort with the model's default",
          );

          assert.deepEqual(settings(await byId(mission.id)), {
            ownerBotId: dev.id,
            model: fauxModel,
            effort: null,
            effortAuto: false,
          });
        }

        assert.equal(pi.unanswered(), 0);
        await threads.manager.close();
        await database.close();

        process.stdout.write(
          "create_mission and hand_off_mission ran Missions on the model and effort an agent chose, fell back to the owner then the account, and refused models and efforts the account doesn't offer without starting or changing anything.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
