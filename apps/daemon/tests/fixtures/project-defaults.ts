import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { noMissionDefaults, type ThreadEvent } from "@chef/domain";
import { fauxToolCall } from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  createPantry,
  fauxModel,
  isolate,
  piAccounts,
  reply,
  said,
  scriptedPi,
  Threads,
} from "../controlled-pi";
import { starterAgents } from "./starter-agents";

type Started = Extract<ThreadEvent, { type: "mission-started" }>;

const projectModel = "faux/m2";
const work = "Label the pantry jars.";

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-project-defaults-")))),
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
        const pantry = await database.createProject("Pantry", [repository]);
        const cellar = await database.createProject("Cellar", []);
        const seeded = (await database.snapshot()).bots;
        const dev = seeded.find((bot) => bot.name === "Dev");
        const reviewer = seeded.find((bot) => bot.name === "Reviewer");

        assert.ok(dev && reviewer);

        const pi = scriptedPi();
        const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
        const threads = new Threads(database, dataDirectory, accounts, {
          answered: new Set(["general-ask"]),
        });

        const stored = async (id: string) => {
          const mission = (await database.snapshot()).missions.find((item) => item.id === id);

          assert.ok(mission);

          return mission;
        };

        await database.setThreadSettings({ approvalMode: "ask" });

        const model = {
          agentAccountId,
          model: projectModel,
          effort: "high",
          effortAuto: false,
        } as const;

        assert.equal(
          await database.setProjectMissionDefaults(pantry, {
            model,
            approvalMode: "yolo",
            mode: "checkout",
          }),
          true,
        );

        pi.script(act(bash("project-yolo", "echo one")), reply("Done."));
        const yolo = await threads.start(pantry, agentAccountId, "ask", "Run freely.");

        await threads.completed(yolo);
        assert.equal((await stored(yolo.id)).approvalMode, "yolo");
        assert.deepEqual(threads.requestedCallIds(yolo.id), [], "the general Ask doesn't apply");

        await database.setProjectMissionDefaults(pantry, {
          model,
          approvalMode: "ask",
          mode: "checkout",
        });

        const after = threads.events.length;

        pi.script(act(bash("project-yolo-again", "echo two")), reply("Done again."));
        await threads.manager.send({
          type: "send-message",
          missionId: yolo.id,
          prompt: "Once more.",
          model: fauxModel,
          effort: null,
          approvalMode: "ask",
          context: { mentions: [], attachmentIds: [] },
        });

        assert.equal((await threads.ended(yolo.id, after)).status, "completed");
        assert.equal(
          (await stored(yolo.id)).approvalMode,
          "yolo",
          "a started Mission keeps the mode its Project gave it",
        );

        pi.script(act(bash("general-ask", "echo three")), reply("Asked."));
        const general = await threads.start(cellar, agentAccountId, "ask", "Ask first.");
        const asked = await threads.approval("general-ask");

        await threads.manager.respond(general.id, asked.approvalId, "allow");
        await threads.completed(general);
        assert.equal((await stored(general.id)).approvalFromProject, false);

        await database.setThreadSettings({ approvalMode: "auto" });

        const fromChat = async (call: { projectId: string; model?: string; owner?: string }) => {
          const before = threads.events.length;
          const route: Parameters<typeof pi.script>[0] = (context) =>
            context.messages.some((message) => said(message).includes(work))
              ? reply("Labelled.")
              : context.messages.at(-1)?.role === "toolResult"
                ? reply("Started.")
                : act(fauxToolCall("create_mission", { prompt: work, ...call }));

          pi.script(route, route, route);

          await threads.manager.sendToAgent({
            type: "send-agent-message",
            botId: dev.id,
            prompt: "Start the labels.",
            context: { mentions: [], attachmentIds: [] },
          });

          const started = await threads.next(
            (event): event is Started =>
              event.type === "mission-started" && threads.events.indexOf(event) >= before,
          );

          await threads.completed({ id: started.startedMissionId });
          await threads.until(() => pi.unanswered() === 0);

          await threads.settle(async () =>
            threads.events.some(
              (event, index) =>
                index >= before &&
                event.type === "run-status" &&
                event.missionId === null &&
                event.status === "completed",
            ),
          );

          const mission = await stored(started.startedMissionId);

          return {
            model: mission.model,
            effort: mission.effort,
            approvalMode: mission.approvalMode,
            mode: mission.mode,
          };
        };

        await database.setProjectMissionDefaults(pantry, {
          model,
          approvalMode: "yolo",
          mode: "checkout",
        });

        assert.deepEqual(
          await fromChat({ projectId: pantry }),
          { model: projectModel, effort: "high", approvalMode: "yolo", mode: "checkout" },
          "a Mission from an agent chat takes its Project's settings",
        );

        assert.deepEqual(
          await fromChat({ projectId: pantry, model: fauxModel }),
          { model: fauxModel, effort: null, approvalMode: "yolo", mode: "checkout" },
          "the agent's explicit model wins over the Project's",
        );

        await bots.update(reviewer.id, { approvalMode: "ask" });
        assert.equal(
          (await fromChat({ projectId: pantry, owner: "Reviewer" })).approvalMode,
          "ask",
          "an owner who always asks still asks in a YOLO Project",
        );

        await bots.update(dev.id, { model: fauxModel });
        assert.equal(
          (await fromChat({ projectId: pantry })).model,
          null,
          "the owner agent's own model wins over the Project's",
        );

        await bots.update(dev.id, { model: null });
        await accounts.setModels(agentAccountId, [
          { id: projectModel, name: null, custom: false, favorite: false, enabled: false },
        ]);

        assert.deepEqual(
          await fromChat({ projectId: pantry }),
          { model: null, effort: null, approvalMode: "yolo", mode: "checkout" },
          "a disabled model falls back to the usual one",
        );

        await accounts.setModels(agentAccountId, []);
        await database.setProjectMissionDefaults(pantry, noMissionDefaults);
        assert.deepEqual(
          await fromChat({ projectId: pantry }),
          { model: null, effort: null, approvalMode: "auto", mode: "worktree" },
          "a Project with nothing set starts Missions as before",
        );

        await database.setProjectMissionDefaults(pantry, {
          model,
          approvalMode: "yolo",
          mode: null,
        });

        await threads.manager.close();
        await database.close();
        database = await openDatabase(databasePath);

        const projects = (await database.snapshot()).projects;

        assert.deepEqual(projects.find((item) => item.id === pantry)?.missionDefaults, {
          model,
          approvalMode: "yolo",
          mode: null,
        });

        assert.equal(projects.find((item) => item.id === cellar)?.missionDefaults, undefined);
        assert.equal((await stored(yolo.id)).approvalFromProject, true);
        await database.close();
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
