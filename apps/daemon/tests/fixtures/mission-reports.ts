import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import {
  type Bot,
  isThreadUnread,
  type Mission,
  type MissionOrigin,
  type MissionReportKind,
  type ThreadEvent,
} from "@chef/domain";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  fakeModel,
  held,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
  terminal,
  Threads,
  type RunStatus,
} from "../controlled-agent";
import {
  contentText,
  assistantMessage,
  toolCall,
  type ModelContext,
  type ModelStep,
} from "../fake-agent/model";

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

const lastUser = (context: ModelContext) =>
  said(context.messages.findLast((message) => message.role === "user"));

const lastSection = (prompt: string) => prompt.slice(prompt.lastIndexOf("From Chef,"));

const afterTool = (context: ModelContext) => context.messages.at(-1)?.role === "toolResult";

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-mission-reports-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const hire = (name: string) =>
              database.createBot({
                id: randomUUID(),
                name,
                title: `${name} cook`,
                description: "",
                instructions: "",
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

            const sous = await hire("Sous");
            const chief = await hire("Chief");
            const pastry = await hire("Pastry");
            const busyGate = path.join(directory, "busy-gate");
            const seen: string[] = [];
            const refusals: string[] = [];
            const stopped = held();
            const say = (text: string) => act(toolCall("send_message", { text, final: true }));

            const tellUser = (context: ModelContext, text: string) => {
              if (!afterTool(context)) return say(text);
              const result = context.messages.at(-1);

              assert.ok(result?.role === "toolResult" && result.isError, "the message is refused");
              refusals.push(contentText(result.content));

              return reply("Nothing else to do.");
            };

            const route: ModelStep = (context, ...rest) => {
              const last = lastUser(context);

              if (last.includes("Chef reports on")) {
                if (!afterTool(context)) seen.push(last);

                if (last.includes("The bread is ready.") && !afterTool(context))
                  return act(
                    toolCall("message_agent", {
                      agent: "Sous",
                      message: "Is the bread good? fixture:crust",
                      ask: true,
                    }),
                  );

                return last.includes("The bread is ready.")
                  ? reply("Waiting for Sous.")
                  : tellUser(context, "A mission is done.");
              }

              if (last.includes("Answer from Sous:")) {
                if (last.includes("The crust is ready."))
                  return tellUser(context, "The bread is good.");

                return say("Sous says the salt is ready.");
              }

              if (last.includes("fixture:cellar")) return stopped.step(context, ...rest);

              if (last.includes("fixture:how")) {
                seen.push(last);

                return say("Let me tell you.");
              }

              if (last.includes("fixture:relay"))
                return afterTool(context)
                  ? reply("Waiting for Sous.")
                  : act(
                      toolCall("message_agent", {
                        agent: "Sous",
                        message: "Is the salt in? fixture:salt",
                        ask: true,
                      }),
                    );

              if (last.includes("fixture:glaze"))
                return act(
                  toolCall("hand_off_mission", {
                    agent: "Pastry",
                    note: "Glazed; check it. fixture:cake",
                  }),
                );

              if (last.includes("fixture:busy"))
                return afterTool(context)
                  ? say("Back from the pass.")
                  : act(
                      toolCall("bash", {
                        command: `while [ ! -e '${busyGate}' ]; do sleep 0.02; done`,
                      }),
                    );

              if (last.includes("fixture:stove"))
                return assistantMessage([], {
                  stopReason: "error",
                  errorMessage: "The stove broke.",
                });

              if (last.includes("fixture:knife"))
                return afterTool(context)
                  ? reply("Knife sharpened.")
                  : act(toolCall("bash", { command: "printf sharp" }, { id: "sharpen" }));

              const dish = /fixture:(\w+)/.exec(last)?.[1];

              assert.ok(dish, `Chef answered a scripted turn: ${last.slice(-200)}`);

              return reply(`The ${dish} is ready.`);
            };

            agent.script(...Array.from({ length: 200 }, () => route));

            const timing = { groupingMs: 400, waitingMs: 300 };
            const fromChief: MissionOrigin = { type: "agent-chat", botId: chief.id };
            let threads = new Threads(database, dataDirectory, accounts, {
              answered: new Set(["sharpen"]),
              reportTiming: timing,
            });

            const start = (
              on: Threads,
              prompt: string,
              ownerBotId: string | null,
              options: { approvalMode?: "auto" | "ask"; startedFrom?: MissionOrigin } = {},
            ) =>
              on.manager.start(
                {
                  type: "start-mission",
                  projectId: null,
                  agentAccountId,
                  model: fakeModel,
                  effort: null,
                  approvalMode: options.approvalMode ?? "auto",
                  mode: "checkout",
                  prompt,
                  context: { mentions: [], attachmentIds: [] },
                  ownerBotId,
                },
                { startedFrom: options.startedFrom ?? null },
              );

            const eventually = async (ready: () => Promise<boolean>) => {
              while (!(await ready())) await new Promise((resolve) => setImmediate(resolve));
            };

            const saved = async (bot: Bot) =>
              (await database.undeliveredReports({ wakes: false, botId: bot.id })).map(
                (report) => [report.missionId, report.kind] as const,
              );

            const savedFor = (bot: Bot, mission: Pick<Mission, "id">, kind: MissionReportKind) =>
              eventually(async () =>
                (await saved(bot)).some(([id, saw]) => id === mission.id && saw === kind),
              );

            const unread = async (bot: Bot) => {
              const chat = (await database.snapshot()).threads.find(
                (thread) => thread.botId === bot.id && thread.missionId === null,
              );

              return chat !== undefined && isThreadUnread(chat);
            };

            const markRead = async (bot: Bot) => {
              const threadId = await database.agentChat(bot.id);

              assert.ok(threadId, `${bot.name} has a chat.`);
              await database.setThreadRead(threadId, true);
            };

            const chatRuns = (on: Threads, threadId: string | null) =>
              on.events.filter(
                (event): event is MessageStart =>
                  event.type === "message-start" &&
                  event.role === "user" &&
                  on.threadOf.get(event.runId) === threadId,
              );

            const reportsIn = async (on: Threads, bot: Bot) =>
              chatRuns(on, await database.agentChat(bot.id)).filter(
                (event) => event.author?.type === "chef",
              );

            const reportFor = async (on: Threads, bot: Bot, mission: Pick<Mission, "id">) => {
              let found: MessageStart | undefined;

              await on.settle(async () => {
                found = (await reportsIn(on, bot)).find((event) =>
                  event.context?.reports?.some((report) => report.missionId === mission.id),
                );

                return found !== undefined;
              });

              return found!;
            };

            const runEnded = (on: Threads, runId: string) =>
              on.next(
                (event): event is RunStatus =>
                  event.type === "run-status" &&
                  event.runId === runId &&
                  terminal.has(event.status),
              );

            const replied = (on: Threads, runId: string) =>
              on.events.some(
                (event) =>
                  event.type === "message-start" &&
                  event.role === "assistant" &&
                  event.runId === runId,
              );

            const ask = async (bot: Bot, prompt: string) => {
              const before = threads.events.length;
              const { threadId } = await threads.manager.sendToAgent({
                type: "send-agent-message",
                botId: bot.id,
                prompt,
                context: { mentions: [], attachmentIds: [] },
              });

              const message = await threads.next(
                (event): event is MessageStart =>
                  event.type === "message-start" &&
                  event.role === "user" &&
                  threads.threadOf.get(event.runId) === threadId &&
                  threads.events.indexOf(event) >= before,
              );

              return { threadId, message };
            };

            const answerFrom = (threadId: string, sender: Bot, after: number) =>
              threads.next(
                (event): event is MessageStart =>
                  event.type === "message-start" &&
                  event.role === "user" &&
                  event.author?.type === "bot" &&
                  event.author.botId === sender.id &&
                  threads.threadOf.get(event.runId) === threadId &&
                  threads.events.indexOf(event) >= after,
              );

            const quiet = await start(threads, "Sweep the floor fixture:floor", null);

            await threads.completed(quiet);

            const soup = await start(threads, "Plate the soup fixture:soup", sous.id);

            await threads.completed(soup);
            await savedFor(sous, soup, "done");

            const stove = await start(threads, "Light the stove fixture:stove", sous.id);

            assert.equal((await threads.ended(stove.id)).status, "failed");
            await savedFor(sous, stove, "failed");

            const knife = await start(threads, "Sharpen the knife fixture:knife", sous.id, {
              approvalMode: "ask",
            });

            const approval = await threads.approval("sharpen");

            assert.deepEqual(
              threads.manager.waitingApprovals().map((waiting) => waiting.approvalId),
              [approval.approvalId],
              "the snapshot lists the decision the mission waits on",
            );

            await savedFor(sous, knife, "waiting");
            assert.equal(
              await database.agentChat(sous.id),
              null,
              "an owner's missions start no turn in its chat",
            );

            const how = await ask(sous, "How did it go? fixture:how");

            assert.equal((await runEnded(threads, how.message.runId)).status, "completed");
            assert.ok(await unread(sous), "a reply to the user is unread");
            assert.ok(seen[0]?.includes("The soup is ready."), "the agent knows what it did");
            assert.ok(seen[0]?.includes("The stove broke."));
            assert.ok(seen[0]?.includes("printf sharp"), "and what a mission waits for");
            assert.ok(!seen[0]?.includes("The floor is ready."), "but not other missions");

            await threads.manager.respond(knife.id, approval.approvalId, "allow");
            await threads.completed(knife);
            await savedFor(sous, knife, "done");
            const again = await ask(sous, "And the knife? fixture:how");

            await runEnded(threads, again.message.runId);
            assert.ok(seen[1]?.includes("Knife sharpened."));
            assert.ok(!lastSection(seen[1]!).includes("The soup is ready."), "each outcome once");
            assert.deepEqual(await saved(sous), []);
            await markRead(sous);

            const bread = await start(threads, "Bake the bread fixture:bread", sous.id, {
              startedFrom: fromChief,
            });

            await threads.completed(bread);
            const told = await reportFor(threads, chief, bread);
            const chiefChat = await database.agentChat(chief.id);

            assert.ok(chiefChat);
            const crust = await answerFrom(chiefChat, sous, 0);

            assert.equal((await runEnded(threads, crust.runId)).status, "completed");
            assert.equal(refusals.length, 1, "an answer to a silent turn can't message the user");

            for (const { runId } of [told, crust])
              assert.equal(replied(threads, runId), false, "a report's turn shows no message");

            assert.equal(await unread(chief), false, "a report leaves the starter's chat read");
            assert.equal(await unread(sous), false, "so does another agent's question");
            assert.deepEqual(await reportsIn(threads, sous), []);

            const asked = threads.events.length;

            await ask(chief, "Ask Sous about the salt fixture:relay");
            const salt = await answerFrom(chiefChat, sous, asked);

            await runEnded(threads, salt.runId);
            assert.ok(replied(threads, salt.runId), "the user hears an answer they asked for");
            assert.ok(await unread(chief));
            await markRead(chief);

            const glazed = await start(threads, "Glaze the cake fixture:glaze", sous.id, {
              startedFrom: fromChief,
            });

            await threads.settle(async () => threads.outcomes(glazed.id).length === 2);
            const chain = await reportFor(threads, chief, glazed);

            await runEnded(threads, chain.runId);
            assert.equal(refusals.length, 2, "Chief can't repeat the result to the user");
            assert.deepEqual(
              (await reportsIn(threads, chief))
                .flatMap((event) => event.context?.reports ?? [])
                .filter((report) => report.missionId === glazed.id)
                .map((report) => report.kind),
              ["done"],
              "a mission passed between agents reports once, when the last one ends",
            );

            assert.ok(seen.at(-1)?.includes("The cake is ready."));
            assert.equal(await unread(chief), false);
            assert.equal(await unread(sous), false);
            assert.equal(await unread(pastry), false);

            const busy = await ask(chief, "Hold the pass fixture:busy");

            await threads.next(
              (event): event is Extract<ThreadEvent, { type: "tool-activity" }> =>
                event.type === "tool-activity" &&
                event.status === "running" &&
                event.runId === busy.message.runId,
            );

            const [salad, pie] = await Promise.all([
              start(threads, "Toss the salad fixture:salad", sous.id, { startedFrom: fromChief }),
              start(threads, "Bake the pie fixture:pie", sous.id, { startedFrom: fromChief }),
            ]);

            await Promise.all([threads.completed(salad), threads.completed(pie)]);
            await eventually(
              async () => (await database.undeliveredReports({ wakes: true })).length === 2,
            );

            await writeFile(busyGate, "");
            assert.equal((await runEnded(threads, busy.message.runId)).status, "completed");
            const grouped = await reportFor(threads, chief, salad);

            assert.notEqual(
              grouped.runId,
              busy.message.runId,
              "reports wait for the turn answering the user",
            );

            assert.deepEqual(
              grouped.context?.reports?.map((report) => report.missionId).toSorted(),
              [salad.id, pie.id].toSorted(),
              "reports close together are grouped into one message",
            );

            await runEnded(threads, grouped.runId);
            assert.deepEqual(await database.undeliveredReports({ wakes: true }), []);
            await threads.manager.close();
            assert.deepEqual(threads.failures, []);

            threads = new Threads(database, dataDirectory, accounts, {
              reportTiming: { groupingMs: 60_000, waitingMs: 60_000 },
            });

            const tart = await start(threads, "Bake the tart fixture:tart", sous.id, {
              startedFrom: fromChief,
            });

            await threads.completed(tart);

            const cellar = await start(threads, "Stock the cellar fixture:cellar", sous.id, {
              startedFrom: fromChief,
            });

            await stopped.reached;
            await threads.manager.close();
            assert.deepEqual(threads.outcomes(cellar.id), ["interrupted"]);

            const booted = await database.beginThreadRun(
              { ...cellar, id: randomUUID(), name: "Larder" },
              randomUUID(),
              "Fill the larder.",
              true,
              { mentions: [], attachmentIds: [] },
            );

            await database.interruptThreadRuns();

            const kept = await database.undeliveredReports({ wakes: true, botId: chief.id });

            assert.deepEqual(
              kept.map((report) => [report.missionId, report.kind]),
              [
                [tart.id, "done"],
                [cellar.id, "failed"],
                [booted.at(0)?.missionId, "failed"],
              ],
              "reports are saved before delivery, interrupted turns included",
            );

            threads = new Threads(database, dataDirectory, accounts, { reportTiming: timing });
            await threads.manager.recover();
            const recovered = await reportFor(threads, chief, tart);

            assert.deepEqual(
              recovered.context?.reports?.map((report) => report.reportId),
              kept.map((report) => report.id),
              "after a restart the saved reports go out together",
            );

            await runEnded(threads, recovered.runId);
            assert.deepEqual(await database.undeliveredReports({ wakes: true }), []);
            await threads.manager.recover();
            assert.equal((await reportsIn(threads, chief)).length, 1, "delivered once");
            await threads.manager.close();
            assert.deepEqual(threads.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Missions kept their outcome for their owner's next chat with the user, and reported to the agent that started them once per hand-off chain, in silent turns, grouped, and across a restart.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
