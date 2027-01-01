import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { Mission, ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  createPantry,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
  terminal,
  Threads,
  type RunStatus,
} from "../controlled-agent";
import { contentText, toolCall, type ModelContext, type ModelStep } from "../fake-agent/model";
import { starterAgents } from "./starter-agents";

type Spawn = { prompt: string; projectId?: string | null; owner?: string | null };

const spawn = (id: string, args: Spawn) => act(toolCall("create_mission", args, { id }));

const asks = (context: ModelContext, prompt: string) =>
  context.messages.some((message) => said(message).includes(prompt));

const answered = (context: ModelContext) =>
  context.messages.flatMap((message) =>
    message.role === "toolResult"
      ? [
          {
            callId: message.toolCallId,
            text: contentText(message.content),
            isError: message.isError,
          },
        ]
      : [],
  );

function caller(
  prompt: string,
  calls: ReadonlyArray<readonly [string, Spawn]>,
  missionPrompts: ReadonlyArray<string>,
  results: Map<string, { text: string; isError: boolean }>,
): ModelStep {
  return (context) => {
    if (missionPrompts.some((started) => asks(context, started))) return reply("On it.");
    assert.ok(asks(context, prompt), "Chef answered the calling chat.");

    const done = answered(context);
    const next = calls[done.length];

    if (next) return spawn(...next);
    for (const result of done) results.set(result.callId, result);

    return reply("Started.");
  };
}

const turns = (
  calls: ReadonlyArray<unknown>,
  missionPrompts: ReadonlyArray<string>,
  route: ModelStep,
) => Array.from({ length: calls.length + 1 + missionPrompts.length }, () => route);

type MissionStarted = Extract<ThreadEvent, { type: "mission-started" }>;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-agent-missions-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const databasePath = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        let database = await openDatabase(databasePath);
        const bots = new Bots(database);
        await bots.seed(starterAgents());
        const projectId = await database.createProject("Pantry", [repository]);
        const cellarId = await database.createProject("Cellar", []);
        const seeded = (await database.snapshot()).bots;
        const dev = seeded.find((bot) => bot.name === "Dev");
        const reviewer = seeded.find((bot) => bot.name === "Reviewer");

        assert.ok(dev && reviewer);
        const archie = await bots.create({
          name: "Archie",
          title: "Archived helper",
          description: "",
          instructions: "",
          harnessId: "chef",
          approvalMode: "auto",
          availability: { type: "everywhere" },
        });

        await bots.setArchived(archie.id, true);

        const agent = scriptedAgent();
        const { accounts, agentAccountId } = await agentAccounts(database, dataDirectory, agent);
        const threads = new Threads(database, dataDirectory, accounts, {
          answered: new Set(["ask-denied", "ask-allowed"]),
        });

        const missions = async () => (await database.snapshot()).missions;
        const byId = async (id: string) => {
          const found = (await missions()).find((mission) => mission.id === id);

          assert.ok(found, `Mission ${id} exists.`);

          return found;
        };

        const chatEnded = (threadId: string, after: number) =>
          threads.next(
            (event): event is RunStatus =>
              event.type === "run-status" &&
              terminal.has(event.status) &&
              threads.threadOf.get(event.runId) === threadId &&
              threads.events.indexOf(event) >= after,
          );

        const message = (botId: string, prompt: string) => ({
          type: "send-agent-message" as const,
          botId,
          prompt,
          context: { mentions: [], attachmentIds: [] },
        });

        const started = (result: { text: string; isError: boolean } | undefined) => {
          assert.equal(result?.isError, false, result?.text);

          return byId(JSON.parse(result!.text).id);
        };

        const settled = async (mission: Pick<Mission, "id">) => {
          await threads.completed(mission);

          return byId(mission.id);
        };

        const fromChat = { type: "agent-chat" as const, botId: dev.id };

        let devChatMissions: string[] = [];

        {
          const prompts = {
            own: "Fix the pantry door hinge.",
            handed: "Review the hinge fix.",
            unowned: "Write a grocery list.",
          };

          const calls = [
            ["own", { prompt: prompts.own, projectId }],
            ["handed", { prompt: prompts.handed, projectId: cellarId, owner: "reviewer" }],
            ["unowned", { prompt: prompts.unowned, projectId: null, owner: null }],
            ["unknown", { prompt: "Never runs.", projectId, owner: "Nobody" }],
            ["archived", { prompt: "Never runs.", projectId, owner: "Archie" }],
            ["no-project", { prompt: "Never runs." }],
          ] as const;

          const results = new Map<string, { text: string; isError: boolean }>();
          const route = caller("Split the pantry work.", calls, Object.values(prompts), results);

          agent.script(...turns(calls, Object.values(prompts), route));

          const chat = await threads.manager.sendToAgent(message(dev.id, "Split the pantry work."));

          assert.equal((await chatEnded(chat.threadId, 0)).status, "completed");
          assert.deepEqual(threads.failures, []);

          const own = await settled(await started(results.get("own")));
          const handed = await settled(await started(results.get("handed")));
          const unowned = await settled(await started(results.get("unowned")));

          assert.equal(own.ownerBotId, dev.id, "a Mission from an agent chat is the agent's own");
          assert.equal(handed.ownerBotId, reviewer.id, "owner hands the Mission to another agent");
          assert.equal(unowned.ownerBotId, null, "a null owner starts a Mission with no agent");

          for (const mission of [own, handed, unowned])
            assert.deepEqual(
              {
                projectId: mission.projectId,
                agentAccountId: mission.agentAccountId,
                model: mission.model,
                effort: mission.effort,
                effortAuto: mission.effortAuto,
                approvalMode: mission.approvalMode,
                mode: mission.mode,
                parentMissionId: mission.parentMissionId,
                startedFrom: mission.startedFrom,
              },
              {
                projectId: mission === own ? projectId : mission === handed ? cellarId : null,
                agentAccountId,
                model: null,
                effort: null,
                effortAuto: false,
                approvalMode: "auto",
                mode: "worktree",
                parentMissionId: null,
                startedFrom: fromChat,
              },
              "a Mission from an agent chat leaves its model and effort to its owner agent, then the account defaults",
            );

          assert.equal(own.workspaces.length, 1, "the Mission runs in a worktree of its own");
          assert.deepEqual(threads.userPrompts(own.id), [prompts.own]);

          const ownAnswer = threads.events.find(
            (event) =>
              event.type === "message-start" &&
              event.role === "assistant" &&
              event.missionId === own.id,
          );

          assert.ok(ownAnswer?.type === "message-start");
          assert.deepEqual(
            ownAnswer.author,
            { type: "bot", botId: dev.id, name: "Dev" },
            "the owner answers in the Mission",
          );

          assert.match(results.get("unknown")?.text ?? "", /no agent named Nobody/);
          assert.match(results.get("archived")?.text ?? "", /no agent named Archie/);
          assert.match(results.get("no-project")?.text ?? "", /Choose the Project/);

          for (const callId of ["unknown", "archived", "no-project"])
            assert.equal(results.get(callId)?.isError, true, callId);

          assert.equal((await missions()).length, 3, "the refused calls started nothing");

          const recorded = threads.events.filter(
            (event): event is MissionStarted => event.type === "mission-started",
          );

          assert.deepEqual(
            recorded.map((event) => [
              event.missionId,
              threads.threadOf.get(event.runId),
              event.startedMissionId,
            ]),
            [own, handed, unowned].map((mission) => [null, chat.threadId, mission.id]),
            "the agent chat records each Mission it started",
          );

          devChatMissions = [own.id, handed.id, unowned.id];
        }

        {
          const prompts = { kept: "Oil the hinge.", handed: "Check the oiled hinge." };
          const calls = [
            ["kept", { prompt: prompts.kept }],
            ["handed", { prompt: prompts.handed, owner: "Reviewer" }],
          ] as const;

          const results = new Map<string, { text: string; isError: boolean }>();
          const route = caller("Plan the hinge work.", calls, Object.values(prompts), results);

          agent.script(...turns(calls, Object.values(prompts), route));

          const parent = await threads.manager.start({
            type: "start-mission",
            projectId: cellarId,
            agentAccountId,
            model: fakeModel,
            effort: "low",
            approvalMode: "auto",
            mode: "checkout",
            prompt: "Plan the hinge work.",
            context: { mentions: [], attachmentIds: [] },
            ownerBotId: dev.id,
          });

          await threads.completed(parent);

          const kept = await settled(await started(results.get("kept")));
          const handed = await settled(await started(results.get("handed")));

          assert.equal(kept.ownerBotId, dev.id, "the new Mission keeps its parent's owner");
          assert.equal(handed.ownerBotId, reviewer.id);

          for (const mission of [kept, handed])
            assert.deepEqual(
              {
                projectId: mission.projectId,
                model: mission.model,
                effort: mission.effort,
                approvalMode: mission.approvalMode,
                startedFrom: mission.startedFrom,
                parentMissionId: mission.parentMissionId,
              },
              {
                projectId: cellarId,
                model: fakeModel,
                effort: "low",
                approvalMode: "auto",
                startedFrom: { type: "mission", missionId: parent.id },
                parentMissionId: null,
              },
            );

          assert.deepEqual(
            threads.events
              .filter((event): event is MissionStarted => event.type === "mission-started")
              .filter((event) => event.missionId === parent.id)
              .map((event) => event.startedMissionId),
            [kept.id, handed.id],
            "the Mission records each Mission it started",
          );
        }

        {
          await bots.update(reviewer.id, { approvalMode: "ask" });

          const prompt = "Sweep the pantry floor.";
          const calls = [
            ["ask-denied", { prompt: "Denied work.", projectId: cellarId }],
            ["ask-allowed", { prompt, projectId: cellarId }],
          ] as const;

          const results = new Map<string, { text: string; isError: boolean }>();
          const route = caller("Ask before starting.", calls, [prompt], results);

          agent.script(...turns(calls, [prompt], route));

          const before = (await missions()).length;
          const after = threads.events.length;
          const chat = await threads.manager.sendToAgent(
            message(reviewer.id, "Ask before starting."),
          );

          const denied = await threads.approval("ask-denied");

          assert.equal(denied.toolName, "create_mission");
          assert.equal((await missions()).length, before, "nothing starts before approval");
          await threads.manager.respond(chat.threadId, denied.approvalId, "deny");

          const allowed = await threads.approval("ask-allowed");

          assert.equal((await missions()).length, before, "a denial started nothing");
          await threads.manager.respond(chat.threadId, allowed.approvalId, "allow");
          assert.equal((await chatEnded(chat.threadId, after)).status, "completed");

          const asking = await settled(await started(results.get("ask-allowed")));

          assert.equal(asking.ownerBotId, reviewer.id);
          assert.equal(
            asking.approvalMode,
            "ask",
            "an owner who always asks makes the Mission ask",
          );

          assert.deepEqual(asking.startedFrom, { type: "agent-chat", botId: reviewer.id });
          assert.equal((await missions()).length, before + 1);
        }

        assert.equal(agent.unanswered(), 0);
        await threads.manager.close();
        await database.close();

        database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const find = async (id: string) =>
              (await database.snapshot()).missions.find((mission) => mission.id === id);

            for (const id of devChatMissions)
              assert.deepEqual((await find(id))?.startedFrom, fromChat);

            assert.equal(await database.setBotArchived(dev.id, true), true);
            assert.ok(await database.deleteBot(dev.id));

            for (const id of devChatMissions)
              assert.equal((await find(id))?.startedFrom, null, "deleting the agent clears it");
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Agents started Missions from their chats and from Missions, owned by themselves, by another agent or by no agent, with the owner's settings then the account defaults; unknown and archived owners and a missing Project started nothing, an asking agent's denial started nothing, and the starting chat or Mission recorded each one.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
