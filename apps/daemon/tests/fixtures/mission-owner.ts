import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { type Database, openDatabase } from "@chef/database";
import type { Mission, ThreadEvent } from "@chef/domain";
import type { StartMissionCommand } from "@chef/protocol";
import { type Context, fauxProvider } from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import { ThreadError } from "../../src/threads/errors";
import {
  act,
  bash,
  createPantry,
  isolate,
  piAccounts,
  reply,
  routeScriptedSteps,
  said,
  terminal,
  Threads,
} from "../controlled-pi";

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

type Delta = Extract<ThreadEvent, { type: "message-delta" }>;

interface Request {
  readonly speaker: string;
  readonly model: string;
  readonly reasoning: unknown;
  readonly system: string;
  readonly prompt: string;
}

const systemOf = (context: Context) => {
  const sections = new Map<string, string | null>();

  for (const message of context.messages)
    if (message.role === "system")
      for (const [name, text] of Object.entries(message.sections ?? {})) sections.set(name, text);

  return JSON.stringify([...sections.values()]);
};

const speakerOf = (context: Context) => {
  const system = systemOf(context);

  for (const name of ["Lead", "Dev", "Reviewer", "Eggbot"])
    if (system.includes(`You are ${name}, `)) return name;

  return "Pi";
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-mission-owner-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const databasePath = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        const requests: Request[] = [];
        const faux = fauxProvider({
          provider: "faux",
          models: [
            { id: "m1", reasoning: true },
            { id: "m2", reasoning: true },
          ],
          tokenSize: { min: 100_000, max: 100_000 },
        });

        const pi = {
          provider: faux.provider,
          ...routeScriptedSteps(faux, (context, options, _state, model) =>
            requests.push({
              speaker: speakerOf(context),
              model: model.id,
              reasoning: options?.reasoning,
              system: systemOf(context),
              prompt: said(context.messages.findLast((message) => message.role === "user")),
            }),
          ),
        };

        const session = async (database: Database) => {
          const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
          const threads = new Threads(database, dataDirectory, accounts, {
            answered: new Set(["dev-lists"]),
          });

          const rootOf = async (prompt: string) =>
            (
              await threads.next(
                (event): event is Delta =>
                  event.type === "message-delta" &&
                  event.text === prompt &&
                  threads.events.some(
                    (start) =>
                      start.type === "message-start" &&
                      start.messageId === event.messageId &&
                      start.role === "user",
                  ),
              )
            ).runId;

          const finished = async (runId: string) => {
            const status = await threads.next(
              (event): event is RunStatus =>
                event.type === "run-status" && event.runId === runId && terminal.has(event.status),
            );

            assert.equal(status.status, "completed", status.message ?? undefined);
          };

          const start = (
            prompt: string,
            fields: Partial<StartMissionCommand> = {},
          ): Promise<Mission> =>
            threads.manager.start({
              type: "start-mission",
              projectId: fields.projectId === undefined ? projectId : fields.projectId,
              agentAccountId,
              model: null,
              effort: null,
              approvalMode: "auto",
              mode: "checkout",
              prompt,
              context: { mentions: [], attachmentIds: [] },
              ...fields,
            });

          const send = async (
            mission: Mission,
            prompt: string,
            context: Partial<StartMissionCommand["context"]> = {},
            settings: { model?: string | null; effort?: "low" | "high" | null } = {},
          ) => {
            await threads.manager.send({
              type: "send-message",
              missionId: mission.id,
              prompt,
              model: settings.model ?? null,
              effort: settings.effort ?? null,
              approvalMode: "auto",
              context: { mentions: [], attachmentIds: [], ...context },
            });

            return rootOf(prompt);
          };

          const authorsOf = (runId: string) =>
            threads.events.flatMap((event) =>
              event.type === "message-start" && event.runId === runId && event.role === "assistant"
                ? [event.author ?? null]
                : [],
            );

          const children = (runId: string) =>
            threads.events.filter(
              (event) => event.type === "run-started" && event.parentRunId === runId,
            );

          return { threads, start, send, rootOf, finished, authorsOf, children, agentAccountId };
        };

        const projectId = await (async () => {
          const database = await openDatabase(databasePath);
          const id = await database.createProject("Pantry", [repository]);

          await database.close();

          return id;
        })();

        let devId = "";
        let owned: Mission | undefined;

        let database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            assert.equal(await new Bots(database).seed(), true, "starter agents are hired once");
            assert.equal(await new Bots(database).seed(), false, "and never again");
            const { bots } = await database.snapshot();
            const dev = bots.find((bot) => bot.name === "Dev");
            const reviewer = bots.find((bot) => bot.name === "Reviewer");

            assert.ok(dev && reviewer, "Dev and Reviewer are starter agents");
            devId = dev.id;

            await new Bots(database).update(dev.id, {
              model: "faux/m2",
              effort: "high",
              approvalMode: "ask",
              instructions: "Always count the jars.",
            });

            const { threads, start, send, rootOf, finished, authorsOf, children } =
              await session(database);

            pi.script(reply("Pi here."));

            const loose = await start("Hello", {
              context: {
                mentions: [],
                attachmentIds: [],
                recipients: [{ type: "bot", botId: dev.id }],
              },
            });

            const hello = await rootOf("Hello");
            await finished(hello);

            assert.equal(loose.ownerBotId, null, "a mission started without an owner has no agent");
            assert.equal(
              (await database.snapshot()).missions.find((mission) => mission.id === loose.id)
                ?.ownerBotId,
              null,
            );

            assert.deepEqual(authorsOf(hello), [null], "plain Pi answers a mission with no agent");
            assert.deepEqual(children(hello), [], "no other agent answers it");
            assert.equal(requests.at(-1)?.speaker, "Pi");
            assert.doesNotMatch(
              requests.at(-1)?.system ?? "",
              /You are (Lead|Dev|Reviewer|Eggbot), |owns this Chef mission/,
              "plain Pi runs with no agent persona",
            );

            assert.equal(requests.at(-1)?.model, "m1", "Pi runs on the account's default model");

            const prompt = threads.events.find(
              (event) =>
                event.type === "message-start" && event.runId === hello && event.role === "user",
            );

            assert.ok(prompt?.type === "message-start");
            assert.equal(prompt.context?.recipients, undefined, "the daemon picks who answers");

            pi.script(reply("Pi again."));

            const mentioned = await send(loose, "@Dev look at the shelf", {
              mentions: [{ start: 0, end: 4, target: { type: "bot", botId: dev.id } }],
              recipients: [{ type: "bot", botId: reviewer.id }],
            });

            await finished(mentioned);
            assert.deepEqual(authorsOf(mentioned), [null], "a mention doesn't route the message");
            assert.deepEqual(children(mentioned), []);
            assert.match(
              requests.at(-1)?.prompt ?? "",
              /mentioning it doesn't send it this message/,
            );

            pi.script((context) => {
              assert.equal(speakerOf(context), "Dev");

              return act(bash("dev-lists", "ls"));
            }, reply("Dev reporting."));

            const devStart = threads.events.length;

            owned = await start("Stock the pantry", { ownerBotId: dev.id });
            assert.equal(owned.ownerBotId, dev.id);

            const asked = await threads.approval("dev-lists");
            const stocking = await rootOf("Stock the pantry");

            assert.equal(asked.runId, stocking, "the owner answers in the mission's own run");
            assert.ok(
              threads.events.indexOf(asked) >= devStart,
              "an owner that always asks asks even when the mission is on auto",
            );

            await threads.manager.respond(owned.id, asked.approvalId, "allow");
            await finished(stocking);

            assert.deepEqual(
              [...new Set(authorsOf(stocking).map((author) => JSON.stringify(author)))],
              [JSON.stringify({ type: "bot", botId: dev.id, name: "Dev" })],
              "every reply in an owned mission is written by its owner",
            );

            assert.deepEqual(children(stocking), [], "the owner answers without a child run");

            const devCalls = requests.filter((request) => request.speaker === "Dev");

            assert.deepEqual(
              devCalls.map(({ model, reasoning }) => [model, reasoning]),
              [
                ["m2", "high"],
                ["m2", "high"],
              ],
              "with no model or effort of its own, the mission runs on the owner's",
            );

            const system = devCalls[0]?.system ?? "";

            assert.match(system, /You are Dev, Software developer, the agent who owns this/);
            assert.match(system, /Always count the jars\./);
            assert.match(system, /Reviewer \(Code reviewer\)/);
            assert.doesNotMatch(system, /The chat has the user|Chef \(|\(the default agent\)/);
            assert.doesNotMatch(system, /"name":"ask_agent"/, "agents can't consult each other");

            pi.script(reply("Low and steady."));

            const steady = await send(
              owned,
              "Use the small model",
              {},
              {
                model: "faux/m1",
                effort: "low",
              },
            );

            await finished(steady);
            assert.deepEqual(authorsOf(steady), [{ type: "bot", botId: dev.id, name: "Dev" }]);
            assert.deepEqual(
              [requests.at(-1)?.speaker, requests.at(-1)?.model, requests.at(-1)?.reasoning],
              ["Dev", "m1", "low"],
              "the mission's own model and effort win over the owner's",
            );

            await assert.rejects(
              start("Nobody owns this", { ownerBotId: "00000000-0000-4000-8000-000000000000" }),
              (cause) => cause instanceof ThreadError && /no longer exists/.test(cause.message),
            );

            await new Bots(database).update(reviewer.id, {
              availability: { type: "outside-projects" },
            });

            await assert.rejects(
              start("Review the pantry", { ownerBotId: reviewer.id }),
              (cause) => cause instanceof ThreadError && /isn't available/.test(cause.message),
            );

            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        assert.ok(owned);
        database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const ownerOf = async (missionId: string) =>
              (await database.snapshot()).missions.find((mission) => mission.id === missionId)
                ?.ownerBotId;

            assert.equal(await ownerOf(owned!.id), devId, "the owner survives a restart");

            const { threads, send, finished, authorsOf } = await session(database);

            pi.script(reply("Still here."));

            const again = await send(owned!, "Still there?");
            await finished(again);
            assert.deepEqual(authorsOf(again), [{ type: "bot", botId: devId, name: "Dev" }]);
            assert.equal(requests.at(-1)?.speaker, "Dev");

            await new Bots(database).setArchived(devId, true);

            assert.equal(await ownerOf(owned!.id), null, "deleting the owner leaves no agent");

            pi.script(reply("Pi takes it from here."));

            const after = await send(owned!, "Who is there now?");
            await finished(after);
            assert.deepEqual(authorsOf(after), [null], "plain Pi answers once the owner is gone");
            assert.equal(requests.at(-1)?.speaker, "Pi");

            const { events } = await database.threadReplay(owned!.id, 0);
            const authors = events.flatMap((event) =>
              event.type === "message-start" && event.role === "assistant"
                ? [event.author?.type === "bot" ? event.author.name : "Pi"]
                : [],
            );

            assert.deepEqual(
              authors.filter((name, index) => name !== authors[index - 1]),
              ["Dev", "Pi"],
              "past messages keep their author",
            );

            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        console.log("mission owner: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
