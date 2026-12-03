import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { Mission, PromptMention, Recipient, ThreadEvent } from "@chef/domain";
import { fauxToolCall, type FauxResponseStep } from "@earendil-works/pi-ai";
import { Effect, Schema } from "effect";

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
  terminal,
} from "../controlled-pi";

type RunStarted = Extract<ThreadEvent, { type: "run-started" }>;

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const Calls = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      messages: Schema.Array(
        Schema.Struct({
          role: Schema.String,
          toolName: Schema.optional(Schema.String),
          isError: Schema.optional(Schema.Boolean),
          toolsAdded: Schema.optional(
            Schema.Array(Schema.Struct({ name: Schema.String, parameters: Schema.Unknown })),
          ),
        }),
      ),
    }),
  ),
);

const speakerOf = (context: Parameters<Extract<FauxResponseStep, Function>>[0]) => {
  const transcript = JSON.stringify(context.messages);

  for (const name of ["Lead", "Dev", "Reviewer", "Eggbot"])
    if (transcript.includes(`You are ${name}, `)) return name;

  return "Pi";
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-agents-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            assert.equal(await new Bots(database).seed(), true, "starter agents are hired once");
            assert.equal(await new Bots(database).seed(), false, "and never again");

            const { bots } = await database.snapshot();
            const dev = bots.find((bot) => bot.name === "Dev");
            const reviewer = bots.find((bot) => bot.name === "Reviewer");

            assert.ok(dev && reviewer, "Dev and Reviewer are starter agents");

            const projectId = await database.createProject("Pantry", [repository]);
            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
            const threads = new Threads(database, dataDirectory, accounts);
            const prompts = new Map<string, string[]>();
            const contexts = new Map<string, string[]>();
            const answers = new Map<string, FauxResponseStep[]>();

            const routed: FauxResponseStep = (context, ...rest) => {
              const speaker = speakerOf(context);
              const asked = context.messages.filter((message) => message.role === "user").map(said);

              prompts.set(speaker, [...(prompts.get(speaker) ?? []), asked.at(-1) ?? ""]);
              contexts.set(speaker, [...(contexts.get(speaker) ?? []), JSON.stringify(context)]);
              const step = answers.get(speaker)?.shift();

              assert.ok(step, `${speaker} answered a call the test never scripted`);

              return step instanceof Function ? step(context, ...rest) : step;
            };

            const expect = (speaker: string, ...steps: FauxResponseStep[]) => {
              answers.set(speaker, [...(answers.get(speaker) ?? []), ...steps]);
              pi.script(...steps.map(() => routed));
            };

            type Delta = Extract<ThreadEvent, { type: "message-delta" }>;

            const rootOf = async (prompt: string) => {
              const delta = await threads.next(
                (event): event is Delta =>
                  event.type === "message-delta" &&
                  event.text === prompt &&
                  threads.events.some(
                    (start) =>
                      start.type === "message-start" &&
                      start.messageId === event.messageId &&
                      start.role === "user",
                  ),
              );

              return delta.runId;
            };

            const finished = async (runId: string) => {
              const status = await threads.next(
                (event): event is RunStatus =>
                  event.type === "run-status" &&
                  event.runId === runId &&
                  terminal.has(event.status),
              );

              assert.equal(status.status, "completed", status.message ?? undefined);
            };

            const send = async (
              mission: Mission,
              prompt: string,
              mentions: PromptMention[],
              recipients?: Recipient[],
            ) => {
              await threads.manager.send({
                type: "send-message",
                missionId: mission.id,
                prompt,
                model: fauxModel,
                effort: null,
                approvalMode: "auto",
                context: recipients
                  ? { mentions, attachmentIds: [], recipients }
                  : { mentions, attachmentIds: [] },
              });

              const runId = await rootOf(prompt);
              await finished(runId);

              return runId;
            };

            const replies = (runId: string) =>
              threads.events.flatMap((event) =>
                event.type === "run-started" && event.parentRunId === runId ? [event] : [],
              );

            const textOf = (runId: string) => {
              const starts = new Map(
                threads.events.flatMap((event) =>
                  event.type === "message-start" &&
                  event.runId === runId &&
                  event.role === "assistant"
                    ? [[event.messageId, event] as const]
                    : [],
                ),
              );

              return threads.events
                .flatMap((event) =>
                  event.type === "message-delta" && starts.has(event.messageId) ? [event.text] : [],
                )
                .join("");
            };

            expect("Pi", reply("Pi here."));

            const mission = await threads.start(projectId, agentAccountId, "auto", "Hello");
            await finished(await rootOf("Hello"));

            const greeting = threads.events.find(
              (event) => event.type === "message-start" && event.role === "assistant",
            );

            assert.ok(greeting?.type === "message-start");
            assert.equal(greeting.author, undefined, "Pi's replies stay unattributed");

            expect("Dev", reply("Dev reporting."));
            expect("Reviewer", reply("Reviewer reporting."));

            const both = await send(mission, "@Dev @Reviewer review the pantry", [
              { start: 0, end: 4, target: { type: "bot", botId: dev.id } },
              { start: 5, end: 14, target: { type: "bot", botId: reviewer.id } },
            ]);

            const spawned = replies(both);

            assert.deepEqual(
              spawned.map((event) => [event.kind, event.agent?.name]).toSorted(),
              [
                ["reply", "Dev"],
                ["reply", "Reviewer"],
              ],
              "each mentioned agent answers in a run of its own",
            );

            for (const event of spawned) {
              const started = threads.events.find(
                (item) => item.type === "message-start" && item.runId === event.runId,
              );

              assert.ok(started?.type === "message-start");
              assert.deepEqual(started.author, {
                type: "bot",
                botId: event.agent?.botId,
                name: event.agent?.name,
              });

              assert.equal(textOf(event.runId), `${event.agent?.name} reporting.`);
            }

            assert.equal(textOf(both), "", "Pi stays out of a message that names other agents");
            assert.match(
              prompts.get("Dev")?.at(-1) ?? "",
              /The chat so far[\s\S]*\[Pi\]: Pi here\./,
              "a new agent reads the chat it joins",
            );

            assert.match(
              prompts.get("Dev")?.at(-1) ?? "",
              /you and to Reviewer, who answer it separately/,
            );

            expect(
              "Dev",
              act(fauxToolCall("ask_agent", { agent: "Reviewer", message: "Is the shelf safe?" })),
              reply("Reviewer says it is safe."),
            );

            expect("Reviewer", reply("Safe."));

            const consulted = await send(mission, "@Dev check the shelf with Reviewer", [
              { start: 0, end: 4, target: { type: "bot", botId: dev.id } },
            ]);

            const [answering, ...others] = replies(consulted).filter(
              (event) => event.kind === "reply",
            );

            assert.equal(others.length, 0);
            assert.ok(answering);

            const consult = threads.events.find(
              (event): event is RunStarted =>
                event.type === "run-started" && event.kind === "consult",
            );

            assert.ok(consult, "the consulted agent answers in a consult run");
            assert.equal(consult.parentRunId, consulted);
            assert.deepEqual(consult.agent, { botId: reviewer.id, name: "Reviewer" });
            assert.deepEqual(consult.requestedBy, { botId: dev.id, name: "Dev" });
            assert.equal(consult.mission, "Is the shelf safe?");
            assert.equal(textOf(consult.runId), "Safe.");
            assert.equal(textOf(answering.runId), "Reviewer says it is safe.");

            const devPrompt = prompts.get("Dev")?.at(-2) ?? "";

            assert.match(
              devPrompt,
              /since you last replied[\s\S]*\[Reviewer\]: Reviewer reporting\./,
              "an agent with a session reads only what others said since it last replied",
            );

            assert.doesNotMatch(devPrompt, /\[Pi\]: Pi here\./);

            // SAFETY: a consult is a quick, read-only question: the agent asked runs no command and edits no file, even in auto mode, and can't ask another agent in turn.
            expect(
              "Dev",
              act(
                fauxToolCall("ask_agent", { agent: "Reviewer", message: "Review the new shelf." }),
              ),
              reply("Shelf shipped and reviewed."),
            );

            expect(
              "Reviewer",
              act(bash("reviewer-touches", "touch reviewed.txt")),
              reply("Reviewed; I couldn't touch the files."),
            );

            const chained = await send(mission, "@Dev build a shelf and get it checked", [
              { start: 0, end: 4, target: { type: "bot", botId: dev.id } },
            ]);

            const [builder] = replies(chained).filter((event) => event.kind === "reply");
            const relay = replies(chained).filter((event) => event.kind === "consult");

            assert.ok(builder);
            assert.deepEqual(
              relay.map((event) => [
                event.requestedBy?.name,
                event.agent?.name,
                event.mission,
                event.requesterRunId,
              ]),
              [["Dev", "Reviewer", "Review the new shelf.", builder.runId]],
              "the consult records the run that asked it",
            );

            assert.ok(
              threads.events.some(
                (tool) =>
                  tool.type === "tool-activity" &&
                  tool.runId === builder.runId &&
                  tool.toolName === "ask_agent" &&
                  tool.callId === relay[0]?.requesterCallId,
              ),
              "the consult records the ask_agent call that made it",
            );

            assert.deepEqual(
              [builder, ...relay].map((event) => textOf(event.runId)),
              ["Shelf shipped and reviewed.", "Reviewed; I couldn't touch the files."],
            );

            const reviewerCalls = Calls(
              (contexts.get("Reviewer") ?? []).slice(-2).map((call) => JSON.parse(call)),
            );

            assert.equal(
              reviewerCalls[1]?.messages.find(
                (message) => message.role === "toolResult" && message.toolName === "bash",
              )?.isError,
              true,
              "a consulted agent's command is refused",
            );

            assert.match(contexts.get("Reviewer")?.at(-1) ?? "", /read-only/);
            assert.equal(
              reviewerCalls[0]?.messages
                .flatMap((message) => message.toolsAdded ?? [])
                .some((tool) => tool.name === "ask_agent"),
              false,
              "a consulted agent can't ask another agent",
            );

            expect("Dev", reply("Dev again."));

            const continued = await send(
              mission,
              "And the fridge?",
              [],
              [{ type: "bot", botId: dev.id }],
            );

            assert.deepEqual(
              replies(continued).map((event) => event.agent?.name),
              ["Dev"],
              "a message with recipients and no mention goes to its recipients",
            );

            assert.equal(textOf(continued), "", "Pi stays out of a message for other agents");
            const saved = threads.events.find(
              (event) =>
                event.type === "message-start" &&
                event.runId === continued &&
                event.role === "user",
            );

            assert.ok(saved?.type === "message-start");
            assert.deepEqual(saved.context?.recipients, [{ type: "bot", botId: dev.id }]);

            expect("Pi", reply("Noted."));

            await send(mission, "Thanks", [], [{ type: "pi" }]);

            const piPrompt = prompts.get("Pi")?.at(-1) ?? "";

            assert.match(piPrompt, /since you last replied[\s\S]*\[Dev\]: Dev reporting\./);
            assert.match(piPrompt, /\[Reviewer\]: Reviewer reporting\./);
            assert.doesNotMatch(piPrompt, /\[Reviewer\]: Safe\./, "consults stay private");
            assert.doesNotMatch(piPrompt, /couldn't touch the files/, "so do read-only reviews");

            await new Bots(database).update(dev.id, { approvalMode: "ask" });

            expect("Dev", act(bash("dev-lists", "ls")), reply("Listed."));

            const listing = send(mission, "@Dev list the pantry", [
              { start: 0, end: 4, target: { type: "bot", botId: dev.id } },
            ]);

            const asked = await threads.approval("dev-lists");

            assert.equal(
              threads.events.find(
                (event): event is RunStarted =>
                  event.type === "run-started" && event.runId === asked.runId,
              )?.agent?.name,
              "Dev",
              "an agent that always asks keeps asking in a chat on auto approvals",
            );

            await threads.manager.respond(mission.id, asked.approvalId, "allow");
            await listing;
            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);

            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        console.log("agents: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
