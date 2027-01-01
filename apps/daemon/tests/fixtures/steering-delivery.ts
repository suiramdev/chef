import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { Author, Mission, ThreadEvent } from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";
import { Effect } from "effect";

import { LiveSessions } from "../../src/agents/live-sessions";
import { steeringGuidance } from "../../src/engines/adapter/tools/chef-tools";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  Threads,
  createPantry,
  fakeModel,
  held,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
} from "../controlled-agent";
import {
  assistantMessage,
  text,
  toolCall,
  type ModelStep,
  type Message,
} from "../fake-agent/model";

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

class SteerlessSessions extends LiveSessions {
  override lease(...input: Parameters<LiveSessions["lease"]>) {
    return super.lease(...input).pipe(Effect.map((session) => ({ ...session, steer: undefined })));
  }
}

const gated = (gate: string) =>
  assistantMessage(
    [
      text("Using npm."),
      toolCall("bash", { command: `while [ ! -e '${gate}' ]; do sleep 0.02; done` }),
    ],
    { stopReason: "toolUse" },
  );

const systemPrompts: string[] = [];

const observed =
  (seen: Message[][], text: string): ModelStep =>
  (context) => {
    seen.push(structuredClone(context.messages));
    systemPrompts.push(JSON.stringify(context.messages.filter((entry) => entry.role === "system")));

    return reply(text);
  };

const sousId = randomUUID();
const sous: Author = { type: "bot", botId: sousId, name: "Sous" };

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-steering-")))),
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

            await database.createBot({
              id: sousId,
              name: "Sous",
              title: "Sous-chef",
              description: "Plates dishes.",
              instructions: "You plate dishes.",
              image: null,
              avatar: null,
              harnessId: "chef",
              agentAccountId,
              model: null,
              effort: null,
              approvalMode: "auto",
              skills: { type: "all" },
              mcpServers: [],
              availability: { type: "everywhere" },
              createdAt: new Date().toISOString(),
              archivedAt: null,
            });

            const steerless = new Threads(database, dataDirectory, accounts, {
              sessions: new SteerlessSessions(),
            });

            const missionWithFinishedRun = async (name: string): Promise<Mission> => {
              const mission: Mission = {
                id: randomUUID(),
                projectId,
                name,
                mode: "checkout",
                harnessId: "chef",
                agentAccountId,
                model: null,
                effort: null,
                approvalMode: "auto",
                workspaces: [],
                lastActivityAt: new Date().toISOString(),
                lastReadAt: null,
                archivedAt: null,
                parentMissionId: null,
                ownerBotId: null,
                startedFrom: null,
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

            const message = (mission: Mission, prompt: string): SendMessageCommand => ({
              type: "send-message",
              missionId: mission.id,
              prompt,
              model: fakeModel,
              effort: null,
              approvalMode: "auto",
              context: { mentions: [], attachmentIds: [] },
            });

            const assistantStarted = (on: Threads, missionId: string) =>
              on.next(
                (event): event is MessageStart =>
                  event.type === "message-start" &&
                  event.role === "assistant" &&
                  event.missionId === missionId,
              );

            const userMessagesByRun = (on: Threads, missionId: string) =>
              on.events.flatMap((event) =>
                event.missionId === missionId &&
                event.type === "message-start" &&
                event.role === "user"
                  ? [event.runId]
                  : [],
              );

            const authors = (on: Threads, missionId: string) =>
              on.events.flatMap((event) =>
                event.missionId === missionId &&
                event.type === "message-start" &&
                event.role === "user"
                  ? [event.author?.type ?? "person"]
                  : [],
              );

            const kitchen = await missionWithFinishedRun("Kitchen");
            const kitchenGate = path.join(directory, "kitchen-gate");
            const kitchenSeen: Message[][] = [];
            const mentioning: SendMessageCommand = {
              ...message(kitchen, "@Sous plate it on the blue dish."),
              context: { mentions: [], attachmentIds: [] },
            };

            agent.script(
              gated(kitchenGate),
              observed(kitchenSeen, "Switched to pnpm."),
              observed(kitchenSeen, "Blue dish it is."),
              observed(kitchenSeen, "Changelog next."),
            );

            assert.equal(
              await threads.manager.send(message(kitchen, "Install the dependencies.")),
              "started",
            );

            await assistantStarted(threads, kitchen.id);
            assert.equal(await threads.manager.send(message(kitchen, "Use pnpm.")), "steered");
            assert.equal(await threads.manager.send(mentioning), "steered");
            assert.equal(
              await threads.manager.send(message(kitchen, "Then write the changelog."), sous),
              "steered",
            );

            assert.deepEqual(await threads.held(kitchen.id), []);
            await writeFile(kitchenGate, "");
            await threads.until(() => threads.outcomes(kitchen.id).length === 1);

            assert.deepEqual(threads.outcomes(kitchen.id), ["completed"]);
            assert.deepEqual(threads.userPrompts(kitchen.id), [
              "Install the dependencies.",
              "Use pnpm.",
              "@Sous plate it on the blue dish.",
              "Then write the changelog.",
            ]);

            assert.equal(
              new Set(userMessagesByRun(threads, kitchen.id)).size,
              1,
              "Every message sent while the agent worked joined its running turn.",
            );

            assert.deepEqual(authors(threads, kitchen.id), ["person", "person", "person", "bot"]);
            assert.deepEqual(
              kitchenSeen.map((context) =>
                said(context.findLast((entry) => entry.role === "user")),
              ),
              ["Use pnpm.", "@Sous plate it on the blue dish.", "Then write the changelog."],
              "Chef got each message, the one that names an agent and the one from an agent included.",
            );

            assert.ok(
              systemPrompts.every((prompt) =>
                prompt.includes(JSON.stringify(steeringGuidance).slice(1, -1)),
              ),
              "The agent's system prompt tells it how to treat a message received mid-turn.",
            );

            const larder = await missionWithFinishedRun("Larder");
            const larderGate = path.join(directory, "larder-gate");

            agent.script(gated(larderGate), reply("Built and tested."));
            assert.equal(await threads.manager.send(message(larder, "Build it.")), "started");
            assert.ok(
              ["steered", "held"].includes(
                await threads.manager.send(message(larder, "Then run the tests.")),
              ),
              "A message sent while the run prepares is steered or held for its first step.",
            );

            await threads.until(() => threads.userPrompts(larder.id).length === 2);
            assert.deepEqual(await threads.held(larder.id), []);
            await writeFile(larderGate, "");
            await threads.until(() => threads.outcomes(larder.id).length === 1);

            assert.deepEqual(threads.outcomes(larder.id), ["completed"]);
            assert.deepEqual(threads.userPrompts(larder.id), ["Build it.", "Then run the tests."]);
            assert.equal(new Set(userMessagesByRun(threads, larder.id)).size, 1);

            const scullery = await missionWithFinishedRun("Scullery");
            const sculleryGate = path.join(directory, "scullery-gate");

            agent.script(
              gated(sculleryGate),
              reply("Installed."),
              reply("Tested."),
              reply("Written."),
            );

            assert.equal(
              await steerless.manager.send(message(scullery, "Install the dependencies.")),
              "started",
            );

            await assistantStarted(steerless, scullery.id);
            assert.equal(await steerless.manager.send(message(scullery, "Run the tests.")), "held");
            assert.equal(
              await steerless.manager.send(message(scullery, "Write the changelog."), sous),
              "held",
            );

            assert.deepEqual(await steerless.held(scullery.id), [
              "Run the tests.",
              "Write the changelog.",
            ]);

            await writeFile(sculleryGate, "");
            await steerless.until(() => steerless.outcomes(scullery.id).length === 3);
            await steerless.settle(async () => (await steerless.held(scullery.id)).length === 0);

            assert.deepEqual(steerless.outcomes(scullery.id), [
              "completed",
              "completed",
              "completed",
            ]);

            assert.deepEqual(steerless.userPrompts(scullery.id), [
              "Install the dependencies.",
              "Run the tests.",
              "Write the changelog.",
            ]);

            assert.deepEqual(authors(steerless, scullery.id), ["person", "person", "bot"]);

            const pantry = await missionWithFinishedRun("Pantry");
            const stopped = held();

            agent.script(stopped.step, reply("Picked up after the stop."));
            assert.equal(await steerless.manager.send(message(pantry, "Keep cooking.")), "started");
            await stopped.reached;
            assert.equal(await steerless.manager.send(message(pantry, "After the stop.")), "held");
            await steerless.manager.cancel(pantry.id);
            await steerless.until(() => steerless.outcomes(pantry.id).length === 2);

            assert.deepEqual(steerless.outcomes(pantry.id), ["cancelled", "completed"]);
            assert.deepEqual(steerless.userPrompts(pantry.id), [
              "Keep cooking.",
              "After the stop.",
            ]);

            const cellar = await missionWithFinishedRun("Cellar");
            const interrupted = held();

            agent.script(interrupted.step);
            assert.equal(
              await steerless.manager.send(message(cellar, "Stock the shelves.")),
              "started",
            );

            await interrupted.reached;
            assert.equal(await steerless.manager.send(message(cellar, "Label the jars.")), "held");
            await steerless.manager.close();

            assert.deepEqual(steerless.outcomes(cellar.id), ["interrupted"]);
            assert.deepEqual(await steerless.held(cellar.id), ["Label the jars."]);

            const restarted = new Threads(database, dataDirectory, accounts);

            agent.script(reply("Labelled after the restart."));
            await restarted.manager.recover();
            await restarted.until(() => restarted.outcomes(cellar.id).length === 1);

            assert.deepEqual(restarted.outcomes(cellar.id), ["completed"]);
            assert.deepEqual(restarted.userPrompts(cellar.id), ["Label the jars."]);
            assert.deepEqual(await restarted.held(cellar.id), []);

            assert.equal(agent.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
            assert.deepEqual(steerless.failures, []);
            assert.deepEqual(restarted.failures, []);
            await threads.manager.close();
            await restarted.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Messages sent while the agent worked were steered into its turn, or held and delivered at its next step or turn, across a restart.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
