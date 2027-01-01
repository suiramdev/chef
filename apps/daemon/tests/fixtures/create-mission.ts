import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { Mission, ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import type { ThreadManager } from "../../src/threads/thread-manager";
import {
  act,
  createPantry,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
  Threads,
} from "../controlled-agent";
import {
  contentText,
  toolCall,
  type AssistantMessage,
  type ModelContext,
  type ModelStep,
} from "../fake-agent/model";

const spawn = (
  id: string,
  args: { prompt: string; projectId?: string | null; subMission?: boolean },
) => act(toolCall("create_mission", args, { id }));

const toolResult = (context: ModelContext, callId: string) => {
  const result = context.messages.find(
    (message) => message.role === "toolResult" && message.toolCallId === callId,
  );

  assert.ok(result?.role === "toolResult", `Chef got no result for ${callId}.`);

  return { text: contentText(result.content), isError: result.isError };
};

const asks = (context: ModelContext, prompt: string) =>
  context.messages.some((message) => said(message).includes(prompt));

type MissionStarted = Extract<ThreadEvent, { type: "mission-started" }>;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-create-mission-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const databasePath = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        let database = await openDatabase(databasePath);
        let parent: Mission | undefined;
        let child: Mission | undefined;
        let looseChildren: string[] = [];

        await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const cellarId = await database.createProject("Cellar", []);
            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const threads = new Threads(database, dataDirectory, accounts, {
              answered: new Set(["ask-spawn", "ask-spawn-denied"]),
            });

            const missions = async () => (await database.snapshot()).missions;
            const start = (
              manager: ThreadManager,
              approvalMode: Mission["approvalMode"],
              prompt: string,
              effortAuto = false,
            ) =>
              manager.start({
                type: "start-mission",
                projectId,
                agentAccountId,
                model: fakeModel,
                effort: "low",
                effortAuto,
                approvalMode,
                mode: "checkout",
                prompt,
                context: { mentions: [], attachmentIds: [] },
              });

            // SAFETY: the child's reply waits until its parent's run has ended, so the parent can only finish if create_mission returned without waiting for the child's run.
            const childPrompt = "Fix the pantry door hinge.";
            const parentEnded = Promise.withResolvers<void>();
            const childReached = Promise.withResolvers<void>();
            let spawnResult: { text: string; isError: boolean } | undefined;

            const route: ModelStep = (context) => {
              if (asks(context, childPrompt)) {
                childReached.resolve();

                return parentEnded.promise.then((): AssistantMessage => reply("Hinge fixed."));
              }

              if (!context.messages.some((message) => message.role === "toolResult"))
                return spawn("spawn", { prompt: childPrompt, subMission: true });

              spawnResult = toolResult(context, "spawn");

              return reply("Started a mission for the hinge.");
            };

            agent.script(route, route, route);

            parent = await start(threads.manager, "auto", "Split the pantry work.");
            await threads.completed(parent);
            parentEnded.resolve();

            assert.ok(spawnResult, "Chef got the create_mission result.");
            assert.equal(spawnResult.isError, false, spawnResult.text);
            const returned: { id: string; name: string } = JSON.parse(spawnResult.text);

            child = (await missions()).find((mission) => mission.id === returned.id);
            assert.ok(child, "create_mission started a Mission.");
            assert.equal(returned.name, "New mission");
            await childReached.promise;
            await threads.completed(child);
            child = (await missions()).find((mission) => mission.id === returned.id);
            assert.ok(child);

            assert.deepEqual(
              {
                parentMissionId: child.parentMissionId,
                projectId: child.projectId,
                agentAccountId: child.agentAccountId,
                model: child.model,
                effort: child.effort,
                effortAuto: child.effortAuto,
                approvalMode: child.approvalMode,
                mode: child.mode,
              },
              {
                parentMissionId: parent.id,
                projectId,
                agentAccountId,
                model: fakeModel,
                effort: "low",
                effortAuto: false,
                approvalMode: "auto",
                mode: "worktree",
              },
            );

            assert.equal(parent.parentMissionId, null, "a Mission the user starts has no parent");
            assert.equal(parent.startedFrom, null, "a Mission the user starts records no starter");
            assert.deepEqual(child.startedFrom, { type: "mission", missionId: parent.id });
            assert.equal(
              child.ownerBotId,
              null,
              "a Mission with no agent starts one with no agent",
            );

            assert.deepEqual(threads.userPrompts(child.id), [childPrompt]);
            assert.equal(child.workspaces.length, 1, "the child runs in a worktree of its own");
            assert.notEqual(child.workspaces[0]?.workspacePath, repository.repositoryPath);

            const started = threads.events.filter(
              (event): event is MissionStarted => event.type === "mission-started",
            );

            assert.deepEqual(
              started.map((event) => [event.missionId, event.startedMissionId]),
              [[parent.id, child.id]],
              "the parent's thread records the Mission it started",
            );

            // SAFETY: a Mission without a Project, one in another Project, and an unknown Project, from one parent run with Auto effort.
            const unknownProject = randomUUID();
            const loosePrompt = "Write a grocery list.";
            const cellarPrompt = "Label the cellar shelves.";
            const before = (await missions()).length;
            const results = new Map<string, { text: string; isError: boolean }>();
            const looseEnded = Promise.withResolvers<void>();

            const routeLoose: ModelStep = (context) => {
              if (asks(context, loosePrompt) || asks(context, cellarPrompt))
                return looseEnded.promise.then((): AssistantMessage => reply("Listed."));

              const answered = context.messages.flatMap((message) =>
                message.role === "toolResult" ? [message.toolCallId] : [],
              );

              if (answered.length === 0)
                return spawn("loose", { prompt: loosePrompt, projectId: null, subMission: true });

              if (answered.length === 1)
                return spawn("cellar", { prompt: cellarPrompt, projectId: cellarId });

              if (answered.length === 2)
                return spawn("unknown", { prompt: "Never runs.", projectId: unknownProject });

              for (const callId of ["loose", "cellar", "unknown"])
                results.set(callId, toolResult(context, callId));

              return reply("Done.");
            };

            agent.script(routeLoose, routeLoose, routeLoose, routeLoose, routeLoose, routeLoose);

            const splitter = await start(threads.manager, "auto", "Split it again.", true);
            await threads.completed(splitter);
            looseEnded.resolve();

            assert.equal(results.get("unknown")?.isError, true);
            assert.match(results.get("unknown")?.text ?? "", new RegExp(unknownProject));
            const spawned = async (callId: string) => {
              const result = results.get(callId);

              assert.equal(result?.isError, false, result?.text);
              const found = (await missions()).find(
                (mission) => mission.id === JSON.parse(result!.text).id,
              );

              assert.ok(found);

              return found;
            };

            const loose = await spawned("loose");
            const cellar = await spawned("cellar");

            assert.equal(loose.projectId, null);
            assert.equal(cellar.projectId, cellarId);

            assert.equal(loose.parentMissionId, splitter.id, "a sub-mission links to its parent");
            assert.equal(
              cellar.parentMissionId,
              null,
              "without subMission it is a Mission of its own",
            );

            for (const started of [loose, cellar])
              assert.deepEqual(
                started.startedFrom,
                { type: "mission", missionId: splitter.id },
                "either way it records the Mission that started it",
              );

            for (const spawnedChild of [loose, cellar])
              assert.equal(spawnedChild.effortAuto, true, "the new Mission inherits Auto effort");

            assert.equal(
              (await missions()).length,
              before + 3,
              "the unknown Project started nothing",
            );

            await threads.completed(loose);
            await threads.completed(cellar);
            looseChildren = [loose.id, cellar.id];

            // SAFETY: in ask mode create_mission waits for the user, and a denial starts nothing.
            const askPrompt = "Sweep the pantry floor.";
            const askEnded = Promise.withResolvers<void>();
            const routeAsk: ModelStep = (context) => {
              if (asks(context, askPrompt))
                return askEnded.promise.then((): AssistantMessage => reply("Swept."));

              const answered = context.messages.filter((message) => message.role === "toolResult");

              if (answered.length === 0)
                return spawn("ask-spawn-denied", { prompt: "Denied work.", subMission: true });

              if (answered.length === 1)
                return spawn("ask-spawn", { prompt: askPrompt, subMission: true });

              return reply("Asked twice.");
            };

            agent.script(routeAsk, routeAsk, routeAsk, routeAsk);

            const asking = await start(threads.manager, "ask", "Ask before splitting.");
            const beforeAsk = (await missions()).length;
            const denied = await threads.approval("ask-spawn-denied");

            assert.equal(denied.toolName, "create_mission");
            assert.equal((await missions()).length, beforeAsk, "nothing starts before approval");
            await threads.manager.respond(asking.id, denied.approvalId, "deny");

            const allowed = await threads.approval("ask-spawn");

            assert.equal((await missions()).length, beforeAsk, "a denial started nothing");
            await threads.manager.respond(asking.id, allowed.approvalId, "allow");
            await threads.completed(asking);
            askEnded.resolve();

            const askChild = (await missions()).find(
              (mission) => mission.parentMissionId === asking.id,
            );

            assert.ok(askChild);
            assert.equal(askChild.approvalMode, "ask");
            assert.equal((await missions()).length, beforeAsk + 1);
            await threads.completed(askChild);
            assert.equal(agent.unanswered(), 0);

            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        assert.ok(parent && child);

        // SAFETY: a restart reopens the database; the parent link is stored, not held in memory.
        database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const find = async (id: string) =>
              (await database.snapshot()).missions.find((mission) => mission.id === id);

            assert.equal((await find(child!.id))?.parentMissionId, parent!.id);

            assert.equal(await database.setMissionArchived(parent!.id, true), true);
            assert.equal((await find(child!.id))?.archivedAt, null, "archiving leaves the child");

            const deleted = await database.deleteMissions([parent!.id], "any");

            assert.deepEqual(deleted.missionIds, [parent!.id]);
            assert.equal(await find(parent!.id), undefined);
            assert.equal(
              (await find(child!.id))?.parentMissionId,
              null,
              "deleting the parent makes the child a top-level Mission",
            );

            assert.equal(
              (await find(child!.id))?.startedFrom,
              null,
              "deleting the parent clears what started the child",
            );

            // SAFETY: deleting a Project deletes its Missions but keeps their children in another Project or without one, as top-level Missions.
            const kept = await Promise.all(looseChildren.map(find));
            const projectId = (await find(child!.id))!.projectId!;

            assert.equal((await database.deleteProject(projectId)).status, "deleted");
            assert.equal(await find(child!.id), undefined, "the Project's Missions go with it");

            for (const before of kept) {
              assert.ok(before);
              assert.deepEqual(
                await find(before.id),
                { ...before, parentMissionId: null, startedFrom: null },
                "a child outside the deleted Project stays intact as a top-level Mission",
              );
            }
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "create_mission started sub-missions and Missions of their own with their parent's settings without waiting for their runs, asked first in ask mode, inherited Auto effort, refused an unknown Project, and the parent link survived a restart, archiving and the deletion of the parent and its Project.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
