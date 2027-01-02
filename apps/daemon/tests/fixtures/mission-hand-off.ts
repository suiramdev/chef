import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setImmediate as nextTick } from "node:timers/promises";

import { type Database, openDatabase } from "@chef/database";
import type { MessageContext, Mission, ThreadEvent } from "@chef/domain";
import {
  type AssistantMessage,
  type Context,
  contentText,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import { ThreadError } from "../../src/threads/errors";
import {
  act,
  createPantry,
  held,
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

type OwnerChanged = Extract<ThreadEvent, { type: "owner-changed" }>;

const systemOf = (context: Context) => {
  const sections = new Map<string, string | null>();

  for (const message of context.messages)
    if (message.role === "system")
      for (const [name, text] of Object.entries(message.sections ?? {})) sections.set(name, text);

  return JSON.stringify([...sections.values()]);
};

const speakerOf = (context: Context) => {
  const system = systemOf(context);

  for (const name of ["Lead", "Dev", "Reviewer", "Recruiter"])
    if (system.includes(`You are ${name}, `)) return name;

  return "Pi";
};

const promptOf = (context: Context) =>
  said(context.messages.findLast((message) => message.role === "user"));

const lastResult = (context: Context) => {
  const result = context.messages.findLast((message) => message.role === "toolResult");

  assert.ok(result?.role === "toolResult", "the tool answered");

  return { text: contentText(result.content), isError: result.isError };
};

const handOff = (id: string, args: { mission?: string; agent: string; note: string }) =>
  act(fauxToolCall("hand_off_mission", args, { id }));

const takeOver = (id: string, args: { mission?: string; note: string }) =>
  act(fauxToolCall("take_over_mission", args, { id }));

const by =
  (speaker: string, answer: (context: Context) => AssistantMessage | Promise<AssistantMessage>) =>
  (context: Context) => {
    assert.equal(speakerOf(context), speaker, `${speaker} answers this turn`);

    return answer(context);
  };

const missionOf = async (database: Database, missionId: string) => {
  const mission = (await database.snapshot()).missions.find((item) => item.id === missionId);

  assert.ok(mission, "the mission is saved");

  return mission;
};

const you = { type: "person", personId: null, name: null } as const;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-mission-hand-off-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const databasePath = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        const faux = fauxProvider({
          provider: "faux",
          models: [{ id: "m1" }],
          tokenSize: { min: 100_000, max: 100_000 },
        });

        const pi = { provider: faux.provider, ...routeScriptedSteps(faux) };

        const session = async (database: Database) => {
          const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
          const threads = new Threads(database, dataDirectory, accounts, {
            answered: new Set(["ask-denied", "ask-allowed"]),
          });

          const ownerOf = async (missionId: string) =>
            (await database.snapshot()).missions.find((mission) => mission.id === missionId)
              ?.ownerBotId;

          const chatOf = async (botId: string) => {
            const threadId = await database.agentChat(botId);

            assert.ok(threadId, "the agent has a chat");

            return threadId;
          };

          const changes = (after: number) =>
            threads.events
              .slice(after)
              .filter((event): event is OwnerChanged => event.type === "owner-changed")
              .map((event) => ({ thread: threads.threadOf.get(event.runId), event }));

          const rootRuns = (missionId: string, after = 0) => [
            ...new Set(
              threads.events
                .slice(after)
                .filter(
                  (event): event is RunStatus =>
                    event.type === "run-status" &&
                    event.status === "preparing" &&
                    event.missionId === missionId,
                )
                .map((event) => event.runId),
            ),
          ];

          const runsEnded = (missionId: string, count: number) =>
            threads.settle(async () => threads.outcomes(missionId).length >= count);

          const answeredBy = (runId: string) =>
            threads.events.flatMap((event) =>
              event.type === "message-start" && event.runId === runId && event.role === "assistant"
                ? [event.author ?? null]
                : [],
            );

          const start = (prompt: string, ownerBotId: string | null) =>
            threads.manager.start({
              type: "start-mission",
              projectId,
              agentAccountId,
              model: null,
              effort: null,
              approvalMode: "auto",
              mode: "checkout",
              prompt,
              context: { mentions: [], attachmentIds: [] },
              ownerBotId,
            });

          const send = (
            mission: Pick<Mission, "id">,
            prompt: string,
            mentions: MessageContext["mentions"] = [],
          ) =>
            threads.manager.send({
              type: "send-message",
              missionId: mission.id,
              prompt,
              model: null,
              effort: null,
              approvalMode: "auto",
              context: { mentions, attachmentIds: [] },
            });

          const chat = (botId: string, prompt: string) =>
            threads.manager.sendToAgent({
              type: "send-agent-message",
              botId,
              prompt,
              context: { mentions: [], attachmentIds: [] },
            });

          const chatEnded = (threadId: string, after: number) =>
            threads.next(
              (event): event is RunStatus =>
                event.type === "run-status" &&
                terminal.has(event.status) &&
                threads.threadOf.get(event.runId) === threadId &&
                threads.events.indexOf(event) >= after,
            );

          const lastEnd = (missionId: string) =>
            threads.events.findLastIndex(
              (event) =>
                event.type === "run-status" &&
                event.missionId === missionId &&
                terminal.has(event.status),
            );

          const resolve = accounts.resolve.bind(accounts);
          const resolveAccount = {
            fail: () => {
              accounts.resolve = () => Promise.reject(new Error("Sign in to Pi again."));
            },
            before: (work: () => Promise<void>) => {
              accounts.resolve = async (...account) => {
                await work();

                return resolve(...account);
              };
            },
            restore: () => {
              accounts.resolve = resolve;
            },
          };

          return {
            lastEnd,
            resolveAccount,
            threads,
            ownerOf,
            chatOf,
            changes,
            rootRuns,
            runsEnded,
            answeredBy,
            start,
            send,
            chat,
            chatEnded,
          };
        };

        const projectId = await (async () => {
          const database = await openDatabase(databasePath);
          const id = await database.createProject("Pantry", [repository]);

          await database.close();

          return id;
        })();

        let database = await openDatabase(databasePath);
        const bots = new Bots(database);

        await bots.seed(starterAgents());
        const seeded = (await database.snapshot()).bots;
        const named = (name: string) => {
          const bot = seeded.find((item) => item.name === name);

          assert.ok(bot, `${name} is a starter agent`);

          return bot;
        };

        const lead = named("Lead");
        const dev = named("Dev");
        const reviewer = named("Reviewer");
        let restarted: Mission | undefined;

        await runPromise(
          attempt(async () => {
            const {
              lastEnd,
              resolveAccount,
              threads,
              ownerOf,
              chatOf,
              changes,
              rootRuns,
              runsEnded,
              answeredBy,
              start,
              send,
              chat,
              chatEnded,
            } = await session(database);

            {
              pi.script(
                by("Pi", () => takeOver("pi-takes", { note: "I'll keep it." })),
                by("Pi", (context) => {
                  const result = lastResult(context);

                  assert.equal(result.isError, true);
                  assert.match(result.text, /Only an agent can take over a mission/);

                  return reply("Pi here.");
                }),
              );

              const loose = await start("Sort the shelves.", null);

              await runsEnded(loose.id, 1);
              assert.equal(await ownerOf(loose.id), null, "plain Pi can't take a mission over");

              const before = threads.events.length;

              await threads.manager.handOff({ missionId: loose.id, ownerBotId: dev.id });

              assert.equal(await ownerOf(loose.id), dev.id, "the user hands the mission to Dev");
              assert.deepEqual(
                changes(before).map(({ thread, event }) => ({
                  thread,
                  missionId: event.missionId,
                  changedMissionId: event.changedMissionId,
                  author: event.author,
                  from: event.from,
                  to: event.to,
                  note: event.note,
                })),
                [loose.id, await chatOf(dev.id)].map((thread) => ({
                  thread,
                  missionId: thread === loose.id ? loose.id : null,
                  changedMissionId: loose.id,
                  author: you,
                  from: null,
                  to: { botId: dev.id, name: "Dev" },
                  note: undefined,
                })),
                "the change shows in the mission's conversation and in Dev's chat",
              );

              assert.deepEqual(
                rootRuns(loose.id, before),
                [],
                "the user's hand-off starts no turn",
              );

              assert.equal(await database.pendingHandOff(loose.id), null);

              const unchanged = threads.events.length;

              await threads.manager.handOff({ missionId: loose.id, ownerBotId: dev.id });
              assert.equal(
                threads.events.length,
                unchanged,
                "handing it to its owner changes nothing",
              );

              await bots.update(reviewer.id, { availability: { type: "outside-projects" } });
              await assert.rejects(
                threads.manager.handOff({ missionId: loose.id, ownerBotId: reviewer.id }),
                (cause) => cause instanceof ThreadError && /isn't available/.test(cause.message),
              );

              await bots.update(reviewer.id, { availability: { type: "everywhere" } });
              assert.equal(await ownerOf(loose.id), dev.id);

              pi.script(by("Dev", () => reply("Dev here.")));
              await send(loose, "Who is there?");
              await runsEnded(loose.id, 2);

              assert.deepEqual(
                answeredBy(rootRuns(loose.id).at(-1)!),
                [{ type: "bot", botId: dev.id, name: "Dev" }],
                "the new owner answers the next message",
              );

              const back = threads.events.length;

              await threads.manager.handOff({ missionId: loose.id, ownerBotId: null });

              assert.equal(await ownerOf(loose.id), null, "the user takes the mission back");
              assert.deepEqual(
                changes(back).map(({ thread, event }) => [thread, event.from, event.to]),
                [loose.id, await chatOf(dev.id)].map((thread) => [
                  thread,
                  { botId: dev.id, name: "Dev" },
                  null,
                ]),
              );

              pi.script(by("Pi", () => reply("Pi again.")));
              await send(loose, "And now?");
              await runsEnded(loose.id, 3);
              assert.deepEqual(answeredBy(rootRuns(loose.id).at(-1)!), [null]);
            }

            const note = "The hinge is oiled; test that the door closes.";
            let hinge: Mission;
            let betweenTurns: string | undefined;

            {
              pi.script(
                by("Lead", () => {
                  resolveAccount.before(async () => {
                    betweenTurns = (await missionOf(database, hinge.id)).lastActivityAt;
                  });

                  return handOff("lead-hands", { agent: "dev", note });
                }),
                by("Dev", async (context) => {
                  const prompt = promptOf(context);

                  assert.equal(
                    betweenTurns,
                    hinge.lastActivityAt,
                    "Lead's turn counts as no output, so nothing notifies the user yet",
                  );

                  assert.deepEqual(
                    (await database.undeliveredReports({ wakes: false })).filter(
                      (report) => report.missionId === hinge.id,
                    ),
                    [],
                    "nor does Chef report it",
                  );

                  assert.match(prompt, /Lead handed this mission to you\. You own it now/);
                  assert.ok(prompt.includes(note), "the new owner's turn carries the note");

                  return reply("The door closes.");
                }),
              );

              hinge = await start("Oil the hinge.", lead.id);
              await runsEnded(hinge.id, 2);
              resolveAccount.restore();
              assert.deepEqual(threads.outcomes(hinge.id), ["completed", "completed"]);

              const [leading, taking] = rootRuns(hinge.id);

              assert.ok(leading && taking);
              assert.deepEqual(answeredBy(leading), [], "handing off ends Lead's turn");
              assert.notEqual(
                (await missionOf(database, hinge.id)).lastActivityAt,
                hinge.lastActivityAt,
                "the last agent's answer is what notifies the user",
              );

              const leadEnded = threads.events.findIndex(
                (event) =>
                  event.type === "run-status" &&
                  event.runId === leading &&
                  terminal.has(event.status),
              );

              const devStarted = threads.events.findIndex(
                (event) => event.type === "run-status" && event.runId === taking,
              );

              assert.ok(leadEnded < devStarted, "Dev's turn starts only once Lead's has ended");
              assert.deepEqual(answeredBy(taking), [{ type: "bot", botId: dev.id, name: "Dev" }]);
              assert.equal(
                threads.events.some(
                  (event) =>
                    event.type === "message-start" &&
                    event.runId === taking &&
                    event.role === "user",
                ),
                false,
                "the hand-off turn adds no message of its own",
              );

              const recorded = changes(0).filter(
                ({ event }) => event.changedMissionId === hinge.id,
              );

              assert.deepEqual(
                recorded.map(({ thread, event }) => ({
                  thread,
                  author: event.author,
                  from: event.from,
                  to: event.to,
                  note: event.note,
                })),
                [hinge.id, await chatOf(lead.id), await chatOf(dev.id)].map((thread) => ({
                  thread,
                  author: { type: "bot", botId: lead.id, name: "Lead" },
                  from: { botId: lead.id, name: "Lead" },
                  to: { botId: dev.id, name: "Dev" },
                  note,
                })),
                "the hand-off shows in the mission and in both agents' chats",
              );

              assert.equal(await database.pendingHandOff(hinge.id), null, "the turn used it up");
            }

            {
              pi.script(
                by("Reviewer", () =>
                  handOff("reviewer-hands", {
                    mission: hinge.id,
                    agent: "Lead",
                    note: "Mine now.",
                  }),
                ),
                by("Reviewer", (context) => {
                  const result = lastResult(context);

                  assert.equal(result.isError, true);
                  assert.equal(result.text, "Only Dev, who owns this mission, can hand it off.");

                  return reply("Only Dev can hand it off.");
                }),
                by("Dev", () =>
                  handOff("dev-nowhere", { mission: "Nowhere", agent: "Lead", note }),
                ),
                by("Dev", (context) => {
                  assert.match(
                    lastResult(context).text,
                    /There is no mission with the id or name Nowhere/,
                  );

                  return handOff("dev-nobody", { mission: hinge.id, agent: "Nobody", note });
                }),
                by("Dev", (context) => {
                  const result = lastResult(context);

                  assert.equal(result.isError, true);
                  assert.match(result.text, /There is no agent named Nobody/);

                  return reply("Nobody to hand it to.");
                }),
              );

              const refused = threads.events.length;
              const asked = await chat(reviewer.id, "Hand the hinge mission to Lead.");

              await chatEnded(asked.threadId, refused);

              const after = threads.events.length;
              const told = await chat(dev.id, "Hand the hinge mission over.");

              await chatEnded(told.threadId, after);
              assert.equal(await ownerOf(hinge.id), dev.id, "refused hand-offs change nothing");
              assert.deepEqual(changes(refused), []);
            }

            {
              await bots.update(reviewer.id, { approvalMode: "ask" });

              const taken = "The user asked me to check the hinge again.";
              const route = (context: Context) =>
                speakerOf(context) === "Reviewer" &&
                /You took over this mission/.test(promptOf(context))
                  ? (() => {
                      assert.match(
                        promptOf(context),
                        /You took over this mission from Dev, as the user asked\./,
                      );

                      assert.ok(promptOf(context).includes(taken));

                      return reply("Hinge checked again.");
                    })()
                  : by("Reviewer", () => reply("I took it over."))(context);

              pi.script(
                by("Reviewer", () =>
                  takeOver("ask-denied", { mission: hinge.id, note: "Not this time." }),
                ),
                by("Reviewer", (context) => {
                  assert.equal(lastResult(context).isError, true);

                  return takeOver("ask-allowed", { mission: hinge.id, note: taken });
                }),
                route,
                route,
              );

              const before = threads.events.length;
              const asked = await chat(reviewer.id, "Take over the hinge mission.");
              const denied = await threads.approval("ask-denied");

              assert.equal(denied.toolName, "take_over_mission");
              await threads.manager.respond(asked.threadId, denied.approvalId, "deny");

              const allowed = await threads.approval("ask-allowed");

              assert.equal(
                await ownerOf(hinge.id),
                dev.id,
                "nothing changes before the user allows it",
              );

              await threads.manager.respond(asked.threadId, allowed.approvalId, "allow");
              await chatEnded(asked.threadId, before);
              await runsEnded(hinge.id, 3);

              assert.equal(await ownerOf(hinge.id), reviewer.id);
              assert.deepEqual(threads.outcomes(hinge.id), ["completed", "completed", "completed"]);
              assert.deepEqual(answeredBy(rootRuns(hinge.id).at(-1)!), [
                { type: "bot", botId: reviewer.id, name: "Reviewer" },
              ]);

              assert.deepEqual(
                changes(before).map(({ thread, event }) => ({
                  thread,
                  author: event.author,
                  from: event.from,
                  to: event.to,
                  note: event.note,
                })),
                [hinge.id, await chatOf(dev.id), await chatOf(reviewer.id)].map((thread) => ({
                  thread,
                  author: { type: "bot", botId: reviewer.id, name: "Reviewer" },
                  from: { botId: dev.id, name: "Dev" },
                  to: { botId: reviewer.id, name: "Reviewer" },
                  note: taken,
                })),
                "taking a mission over shows in the mission and in both agents' chats",
              );

              await bots.update(reviewer.id, { approvalMode: "auto" });
            }

            {
              const gate = Promise.withResolvers<void>();
              const reached = Promise.withResolvers<void>();

              pi.script(
                by("Dev", async () => {
                  reached.resolve();
                  await gate.promise;

                  return reply("Shelf labelled.");
                }),
              );

              const shelf = await start("Label the shelf.", dev.id);

              await reached.promise;
              await threads.manager.handOff({ missionId: shelf.id, ownerBotId: reviewer.id });

              assert.equal(
                await ownerOf(shelf.id),
                reviewer.id,
                "the owner changes during the run",
              );

              assert.equal(rootRuns(shelf.id).length, 1, "and no second run starts beside it");

              gate.resolve();
              await runsEnded(shelf.id, 1);

              const [running] = rootRuns(shelf.id);

              assert.deepEqual(
                answeredBy(running!),
                [{ type: "bot", botId: dev.id, name: "Dev" }],
                "the running turn finishes as Dev",
              );

              pi.script(by("Reviewer", () => reply("Reviewer here.")));
              await send(shelf, "Who has the shelf now?");
              await runsEnded(shelf.id, 2);
              assert.equal(rootRuns(shelf.id).length, 2);
              assert.deepEqual(answeredBy(rootRuns(shelf.id).at(-1)!), [
                { type: "bot", botId: reviewer.id, name: "Reviewer" },
              ]);
            }

            {
              pi.script(
                by("Lead", () => {
                  resolveAccount.fail();

                  return handOff("lead-stalls", { agent: "Dev", note: "Close the door." });
                }),
              );

              const stalled = await start("Fix the door.", lead.id);

              await runsEnded(stalled.id, 2);
              resolveAccount.restore();
              assert.deepEqual(threads.outcomes(stalled.id), ["completed", "failed"]);
              assert.equal(
                (await threads.ended(stalled.id, lastEnd(stalled.id))).message,
                "Dev couldn't start after the hand-off: Sign in to Pi again.",
              );

              assert.notEqual(
                (await missionOf(database, stalled.id)).lastActivityAt,
                stalled.lastActivityAt,
                "a hand-off nobody carries on notifies the user",
              );

              assert.deepEqual(await database.pendingHandOffs(), []);
              assert.equal(threads.failures.splice(0).length, 1);
            }

            {
              const mention: MessageContext["mentions"] = [
                { start: 0, end: 9, target: { type: "bot", botId: reviewer.id } },
              ];

              const ask = (id: string) =>
                act(fauxToolCall("ask_mentioned_agent", { agent: "Reviewer" }, { id }));

              const reportsOf = async (missionId: string) =>
                (await database.undeliveredReports({ wakes: false }))
                  .filter((report) => report.missionId === missionId)
                  .map(({ kind, detail }) => ({ kind, detail }));

              pi.script(by("Dev", () => reply("Lock fitted.")));

              const lock = await start("Fit the lock.", dev.id);

              await runsEnded(lock.id, 1);

              let asked: string | undefined;
              let waiting: string | undefined;

              const answers = (context: Context) => {
                if (speakerOf(context) === "Reviewer") {
                  resolveAccount.before(async () => {
                    waiting = (await missionOf(database, lock.id)).lastActivityAt;
                    assert.deepEqual(
                      await reportsOf(lock.id),
                      [{ kind: "done", detail: "Lock fitted." }],
                      "nor does Chef report the turn that waits for the check",
                    );
                  });

                  return reply("Tighten the screw.");
                }

                return reply("Asked Reviewer.");
              };

              pi.script(
                by("Dev", async () => {
                  asked = (await missionOf(database, lock.id)).lastActivityAt;

                  return ask("ask-check");
                }),
                answers,
                answers,
                by("Dev", (context) => {
                  assert.match(promptOf(context), /Tighten the screw\./);

                  return reply("Screw tightened.");
                }),
              );

              await send(lock, "@Reviewer should check the lock.", mention);
              await runsEnded(lock.id, 4);
              resolveAccount.restore();

              assert.ok(asked);
              assert.equal(waiting, asked, "nothing notifies the user while Dev has the check");
              assert.equal(rootRuns(lock.id).length, 3, "Dev has one more turn for the answer");

              const dealtWith = (await missionOf(database, lock.id)).lastActivityAt;

              assert.notEqual(dealtWith, asked, "Dev's answer to the check notifies the user");

              while ((await reportsOf(lock.id))[0]?.detail !== "Screw tightened.") await nextTick();

              const stalls = (context: Context) => {
                if (speakerOf(context) === "Reviewer") resolveAccount.fail();

                return reply("Fine by me.");
              };

              pi.script(
                by("Dev", () => ask("ask-stalls")),
                stalls,
                stalls,
              );

              await send(lock, "@Reviewer should check it again.", mention);
              await runsEnded(lock.id, 7);
              resolveAccount.restore();

              assert.deepEqual(threads.outcomes(lock.id).slice(4), [
                "completed",
                "completed",
                "failed",
              ]);

              assert.equal(
                (await threads.ended(lock.id, lastEnd(lock.id))).message,
                "Dev couldn't continue after Reviewer's answer: Sign in to Pi again.",
              );

              assert.notEqual(
                (await missionOf(database, lock.id)).lastActivityAt,
                dealtWith,
                "an answer nobody can deal with notifies the user",
              );

              assert.equal(threads.failures.splice(0).length, 1);
            }

            {
              const hold = held();

              pi.script(hold.step);
              restarted = await start("Sort the labels.", lead.id);
              await hold.reached;

              pi.script(
                by("Lead", () =>
                  handOff("lead-restart", {
                    mission: restarted!.id,
                    agent: "Dev",
                    note: "Pick up the labels.",
                  }),
                ),
                by("Lead", (context) => {
                  const result = lastResult(context);

                  assert.equal(result.isError, false, result.text);
                  assert.match(
                    result.text,
                    /^Dev owns ".+" now and takes over with your note once the mission's current run ends\.$/,
                  );

                  return reply("Dev has it.");
                }),
              );

              const before = threads.events.length;
              const told = await chat(lead.id, "Hand the labels to Dev.");

              await chatEnded(told.threadId, before);

              assert.equal(await ownerOf(restarted.id), dev.id, "the owner changes at once");
              assert.equal(rootRuns(restarted.id).length, 1, "Dev waits for Lead's turn to end");
              assert.deepEqual(await database.pendingHandOffs(), [restarted.id]);
            }

            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        assert.ok(restarted);
        database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            assert.deepEqual(
              await database.pendingHandOffs(),
              [restarted!.id],
              "a hand-off waiting on a run survives a restart",
            );

            const { threads, runsEnded, rootRuns, answeredBy } = await session(database);

            pi.script(
              by("Dev", (context) => {
                assert.match(promptOf(context), /Lead handed this mission to you/);
                assert.ok(promptOf(context).includes("Pick up the labels."));

                return reply("Labels picked up.");
              }),
            );

            await threads.manager.recover();
            await runsEnded(restarted!.id, 1);

            assert.deepEqual(threads.outcomes(restarted!.id), ["completed"]);
            assert.deepEqual(answeredBy(rootRuns(restarted!.id)[0]!), [
              { type: "bot", botId: dev.id, name: "Dev" },
            ]);

            assert.deepEqual(await database.pendingHandOffs(), []);
            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        console.log("mission hand-off: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
