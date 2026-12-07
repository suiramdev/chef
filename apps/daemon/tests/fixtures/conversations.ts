import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { type Database, openDatabase } from "@chef/database";
import type { ApprovalMode, Mission, AgentConversation } from "@chef/domain";
import {
  contentText,
  fauxToolCall,
  type Context,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  createPantry,
  fauxModel,
  held,
  isolate,
  piAccounts,
  reply,
  said,
  scriptedPi,
  terminal,
  Threads,
  write,
} from "../controlled-pi";

type Step = Extract<FauxResponseStep, Function>;

const createConversation = (
  id: string,
  args: {
    title: string;
    brief: string;
    assignee?: string;
    access?: "edit" | "read";
  },
) => fauxToolCall("start_conversation", { assignee: "Pi", ...args }, { id });

const results = (context: Context) =>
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

const asks = (context: Context) =>
  context.messages.flatMap((message) => (message.role === "user" ? [said(message)] : []));

const lastAsk = (context: Context) => asks(context).at(-1) ?? "";

const delivered = (context: Context) => /handed off ha(s|ve) ended/.test(lastAsk(context));

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-conversations-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const pantry = repository.repositoryPath;
        const dataDirectory = path.join(directory, "data");
        const databasePath = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        const pi = scriptedPi();
        const handlers = new Map<string, Step>();

        // SAFETY: each engine session is routed by its first prompt, which holds the scenario's token: a Mission's own prompt or a conversation's brief.
        const route: Step = (context, ...rest) => {
          const first = asks(context)[0] ?? "";

          for (const [token, step] of handlers)
            if (first.includes(token)) return step(context, ...rest);

          throw new Error(`No scripted handler for: ${first.slice(-400)}`);
        };

        pi.script(...Array.from({ length: 400 }, () => route));

        let database: Database = await openDatabase(databasePath);
        let projectId = "";
        let agentAccountId = "";
        let survivor: AgentConversation | undefined;
        let four: Mission | undefined;
        const crashHold = held();
        let resumed: Context | undefined;

        handlers.set("MAIN-FOUR", (context) =>
          delivered(context)
            ? reply("Noted the survivor.")
            : results(context).length === 0
              ? act(
                  createConversation("crash", {
                    title: "Survive",
                    brief: "TASK-CRASH: write crash.txt",
                  }),
                )
              : reply("Handed off."),
        );

        handlers.set("TASK-CRASH", (context, ...rest) => {
          if (!/interrupted/.test(lastAsk(context))) return crashHold.step(context, ...rest);

          resumed = context;

          return reply("Recovered the crash work.");
        });

        await runPromise(
          attempt(async () => {
            projectId = await database.createProject("Pantry", [repository]);
            const accounts = await piAccounts(database, dataDirectory, pi);
            agentAccountId = accounts.agentAccountId;
            const threads = new Threads(database, dataDirectory, accounts.accounts);
            const db = database;

            // SAFETY: the snapshot carries conversation summaries; the full conversation, result included, is read from the database.
            const conversations = async () =>
              (
                await Promise.all(
                  (await db.snapshot()).agentConversations.map((conversation) =>
                    db.conversation(conversation.id),
                  ),
                )
              ).flatMap((conversation) => (conversation ? [conversation] : []));

            const named = async (title: string) => {
              const found = (await conversations()).find(
                (conversation) => conversation.title === title,
              );

              assert.ok(found, `There is a conversation named ${title}.`);

              return found;
            };

            const statusIs = (title: string, status: AgentConversation["status"]) =>
              threads.settle(
                async () =>
                  (await conversations()).find((conversation) => conversation.title === title)
                    ?.status === status,
              );

            const children = () =>
              new Set(
                threads.events.flatMap((event) =>
                  event.type === "run-started" ? [event.runId] : [],
                ),
              );

            const outcomesIn = (threadId: string) => {
              const nested = children();

              return threads.events.flatMap((event) =>
                event.type === "run-status" &&
                terminal.has(event.status) &&
                !nested.has(event.runId) &&
                threads.threadOf.get(event.runId) === threadId
                  ? [event.status]
                  : [],
              );
            };

            const endedIn = async (threadId: string, count: number) => {
              await threads.until(() => outcomesIn(threadId).length >= count);

              return outcomesIn(threadId);
            };

            const idle = () =>
              threads.settle(
                async () =>
                  threads.manager.activity().length === 0 &&
                  (await db.undeliveredConversations()).length === 0 &&
                  (await conversations()).every(
                    (conversation) =>
                      conversation.status !== "running" &&
                      conversation.status !== "awaiting-approval",
                  ),
              );

            const promptsIn = (threadId: string) => {
              const starts = new Set(
                threads.events.flatMap((event) =>
                  event.type === "message-start" &&
                  event.role === "user" &&
                  threads.threadOf.get(event.runId) === threadId
                    ? [event.messageId]
                    : [],
                ),
              );

              return threads.events.flatMap((event) =>
                event.type === "message-delta" && starts.has(event.messageId) ? [event.text] : [],
              );
            };

            // SAFETY: the creator's turn ends before the conversation runs, so start_conversation returned without waiting for it; the result then comes back to the creator as a new turn.
            const order: string[] = [];
            const creatorEnded = Promise.withResolvers<void>();

            handlers.set("MAIN-ONE", (context) => {
              if (delivered(context)) {
                order.push("creator-turn");

                return reply("Got the shelf result.");
              }

              if (results(context).length === 0)
                return act(
                  createConversation("shelf", {
                    title: "Shelf",
                    brief: "TASK-SHELF: write shelf.txt",
                  }),
                );

              order.push("creator-returned");

              return reply("Handed off.");
            });

            handlers.set("TASK-SHELF", async (context) => {
              if (results(context).length > 0) return reply("Shelf built from oak.");

              await creatorEnded.promise;
              order.push("conversation-ran");

              return act(write("shelf-write", "shelf.txt", "oak"));
            });

            const one = await threads.start(projectId, agentAccountId, "auto", "MAIN-ONE plan");

            assert.deepEqual(await endedIn(one.id, 1), ["completed"]);
            const created = threads.events.find((event) => event.type === "conversation-started");

            assert.ok(
              created?.type === "conversation-started",
              "the creator's thread records the conversation",
            );

            assert.equal(threads.threadOf.get(created.runId), one.id);
            const shelf = await named("Shelf");

            assert.deepEqual(
              {
                id: shelf.id,
                threadId: shelf.threadId,
                creatorThreadId: shelf.creatorThreadId,
                assignee: shelf.assignee,
                access: shelf.access,
              },
              {
                id: created.conversationId,
                threadId: created.conversationThreadId,
                creatorThreadId: one.id,
                assignee: { botId: null, name: "Pi" },
                access: "edit",
              },
            );

            creatorEnded.resolve();
            await statusIs("Shelf", "done");
            assert.equal((await named("Shelf")).result, "Shelf built from oak.");
            assert.equal(await readFile(path.join(pantry, "shelf.txt"), "utf8"), "oak");
            assert.deepEqual(await endedIn(one.id, 2), ["completed", "completed"]);
            assert.deepEqual(order, ["creator-returned", "conversation-ran", "creator-turn"]);
            assert.match(
              promptsIn(one.id).at(-1) ?? "",
              /Conversation "Shelf" by Chef: done\n\nShelf built/,
            );

            assert.match(promptsIn(shelf.threadId)[0] ?? "", /TASK-SHELF/);

            const savedShelf = (await database.snapshot()).agentConversations.find(
              (conversation) => conversation.id === shelf.id,
            );

            assert.ok(savedShelf?.startedAt, "a conversation records when its run started");
            assert.ok(savedShelf.startedAt >= savedShelf.createdAt);

            const promptAuthors = (threadId: string) =>
              threads.events.flatMap((event) =>
                event.type === "message-start" &&
                event.role === "user" &&
                threads.threadOf.get(event.runId) === threadId
                  ? [event.author ?? null]
                  : [],
              );

            assert.deepEqual(
              promptAuthors(shelf.threadId),
              [{ type: "pi" }],
              "a conversation's brief is authored by the agent that created it, not the user",
            );

            assert.deepEqual(
              promptAuthors(one.id).at(-1),
              { type: "pi" },
              "a delivered result is authored by the conversation's assignee",
            );

            await idle();

            // SAFETY: edit conversations run one after another while a read conversation runs beside them, and the lease the running edit conversation holds refuses every other run's commands, in YOLO and auto mode alike.
            const firstEdit = Promise.withResolvers<void>();
            let firstEditDone = false;
            let secondAfterFirst: boolean | undefined;
            let readRefusal: ReturnType<typeof results>[number] | undefined;

            handlers.set("MAIN-TWO", (context) => {
              if (delivered(context)) return reply("Noted.");

              const made = results(context).length;

              if (made === 0)
                return act(
                  createConversation("e1", {
                    title: "Edit one",
                    brief: "TASK-E1: write e1.txt",
                  }),
                );

              if (made === 1)
                return act(
                  createConversation("e2", {
                    title: "Edit two",
                    brief: "TASK-E2: write e2.txt",
                  }),
                );

              if (made === 2)
                return act(
                  createConversation("r1", {
                    title: "Read one",
                    brief: "TASK-R1: list the pantry",
                    access: "read",
                  }),
                );

              return reply("Three conversations.");
            });

            handlers.set("TASK-E1", async (context) => {
              if (results(context).length > 0) {
                assert.equal(results(context)[0]?.isError, false, results(context)[0]?.text);
                firstEditDone = true;

                return reply("E1 done.");
              }

              await firstEdit.promise;

              return act(bash("e1-bash", "echo one > e1.txt"));
            });

            handlers.set("TASK-E2", (context) => {
              if (results(context).length > 0) return reply("E2 done.");
              secondAfterFirst = firstEditDone;

              return act(bash("e2-bash", "echo two > e2.txt"));
            });

            handlers.set("TASK-R1", (context) => {
              if (results(context).length === 0) return act(bash("r1-bash", "ls"));
              readRefusal = results(context)[0];

              return reply("R1 read.");
            });

            const two = await threads.start(projectId, agentAccountId, "auto", "MAIN-TWO split");

            await statusIs("Read one", "done");
            assert.equal((await named("Edit one")).status, "running");
            assert.equal(
              (await named("Edit two")).status,
              "ready",
              "one edit conversation at a time",
            );

            assert.equal(readRefusal?.isError, true);
            assert.match(readRefusal?.text ?? "", /read-only/);

            for (const [token, mode] of [
              ["USER-YOLO", "yolo"],
              ["USER-AUTO", "auto"],
            ] as const satisfies ReadonlyArray<readonly [string, ApprovalMode]>) {
              let refusal: ReturnType<typeof results>[number] | undefined;

              handlers.set(token, (context) => {
                if (results(context).length === 0)
                  return act(bash(`${token}-bash`, "touch side.txt"));

                refusal = results(context)[0];

                return reply("Blocked.");
              });

              const threadId = await threads.manager.create(two.id);

              await threads.manager.send({
                type: "send-message",
                missionId: two.id,
                threadId,
                prompt: `${token} touch a file`,
                model: fauxModel,
                effort: null,
                approvalMode: mode,
                context: { mentions: [], attachmentIds: [] },
              });

              assert.deepEqual(await endedIn(threadId, 1), ["completed"]);
              assert.equal(refusal?.isError, true, `${mode}: the command was refused`);
              assert.match(refusal?.text ?? "", /working on the conversation "Edit one"/);
            }

            await assert.rejects(access(path.join(pantry, "side.txt")));
            firstEdit.resolve();
            await statusIs("Edit two", "done");
            assert.equal((await named("Edit one")).status, "done");
            assert.equal(
              secondAfterFirst,
              true,
              "the second edit conversation waited for the first",
            );

            assert.equal(await readFile(path.join(pantry, "e2.txt"), "utf8"), "two\n");
            await idle();

            // SAFETY: Stop on a conversation's thread stops only that conversation, stopping the creator stops none of its conversations, and a stopped conversation restarts in its saved session.
            const creatorHold = held();
            const stopHold = held();
            const keepGo = Promise.withResolvers<void>();
            let restarted: Context | undefined;

            handlers.set("MAIN-THREE", (context, ...rest) => {
              if (delivered(context)) return reply("Noted.");

              const made = results(context).length;

              if (made === 0)
                return act(
                  createConversation("a", {
                    title: "Stop me",
                    brief: "TASK-STOP: read",
                    access: "read",
                  }),
                );

              if (made === 1)
                return act(
                  createConversation("b", {
                    title: "Keep me",
                    brief: "TASK-KEEP: read",
                    access: "read",
                  }),
                );

              return creatorHold.step(context, ...rest);
            });

            handlers.set("TASK-STOP", (context, ...rest) => {
              if (!/interrupted/.test(lastAsk(context))) return stopHold.step(context, ...rest);
              restarted = context;

              return reply("Restarted and finished.");
            });

            handlers.set("TASK-KEEP", async () => {
              await keepGo.promise;

              return reply("Kept going.");
            });

            const three = await threads.start(projectId, agentAccountId, "auto", "MAIN-THREE go");

            await creatorHold.reached;
            await stopHold.reached;
            await statusIs("Keep me", "running");
            await threads.manager.cancel(three.id);
            assert.deepEqual(outcomesIn(three.id), ["cancelled"]);
            assert.equal((await named("Stop me")).status, "running");
            assert.equal((await named("Keep me")).status, "running");

            const stopped = await named("Stop me");

            await threads.manager.cancel(stopped.threadId);
            await statusIs("Stop me", "stopped");
            assert.equal((await named("Keep me")).status, "running");
            keepGo.resolve();
            await statusIs("Keep me", "done");
            await assert.rejects(
              threads.manager.restartConversation(three.id, (await named("Keep me")).id),
              /Only a stopped or failed conversation/,
            );

            await threads.manager.restartConversation(three.id, stopped.id);
            await statusIs("Stop me", "done");
            assert.equal((await named("Stop me")).result, "Restarted and finished.");
            assert.ok(restarted);
            assert.match(asks(restarted)[0] ?? "", /TASK-STOP/, "the restart resumed the session");
            await idle();

            // SAFETY: a conversation that hands off its own conversation reports back only after that conversation's result came in; a read conversation can hand off only read conversations, and its follow-up turn stays read-only.
            await db.createBot({
              name: "Dev",
              title: "Software Developer",
              description: "Builds features.",
              instructions: "You build features.",
              image: null,
              avatar: null,
              harnessId: "pi",
              agentAccountId,
              model: null,
              effort: null,
              approvalMode: "auto",
              skills: { type: "all" },
              mcpServers: [],
              availability: { type: "everywhere" },
              id: randomUUID(),
              createdAt: new Date().toISOString(),
              archivedAt: null,
            });

            const creatorHeard: string[] = [];
            let refusal = "";

            handlers.set("MAIN-NEST", (context) => {
              if (delivered(context)) {
                creatorHeard.push(lastAsk(context));

                return reply("Noted the parent.");
              }

              return results(context).length === 0
                ? act(
                    createConversation("p", {
                      title: "Parent",
                      brief: "TASK-PARENT: survey",
                      assignee: "Dev",
                      access: "read",
                    }),
                  )
                : reply("Handed off.");
            });

            handlers.set("TASK-PARENT", (context) => {
              if (delivered(context)) return reply("Parent final with child.");
              const made = results(context);

              if (made.length === 0)
                return act(
                  createConversation("c1", {
                    title: "Child",
                    brief: "TASK-CHILD",
                    assignee: "Dev",
                  }),
                );

              if (made.length === 1) {
                refusal = made[0]!.text;

                return act(
                  createConversation("c2", {
                    title: "Child",
                    brief: "TASK-CHILD",
                    assignee: "Dev",
                    access: "read",
                  }),
                );
              }

              return reply("Parent waiting.");
            });

            handlers.set("TASK-CHILD", () => reply("Child done."));

            await threads.start(projectId, agentAccountId, "auto", "MAIN-NEST go");

            await threads.settle(async () => creatorHeard.length > 0);
            await idle();
            assert.match(refusal, /read-only/);
            assert.equal((await named("Child")).result, "Child done.");
            assert.equal((await named("Parent")).result, "Parent final with child.");
            assert.equal(creatorHeard.length, 1, "the creator hears from the parent once");
            assert.match(creatorHeard[0]!, /Parent final with child/);
            assert.doesNotMatch(creatorHeard[0]!, /Parent waiting/);

            // SAFETY: the daemon closes while a conversation runs.
            four = await threads.start(projectId, agentAccountId, "auto", "MAIN-FOUR go");
            await crashHold.reached;
            await endedIn(four.id, 1);
            survivor = await named("Survive");
            assert.equal(survivor.status, "running");
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        // SAFETY: the boot steps serve runs, on the reopened database.
        database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            assert.ok(survivor && four);
            await database.interruptThreadRuns();
            await database.recoverConversations();

            const { accounts } = await piAccounts(database, dataDirectory, pi);
            const threads = new Threads(database, dataDirectory, accounts);
            const db = database;
            const current = async () => db.conversation(survivor!.id);

            assert.equal(
              (await current())?.status,
              "ready",
              "a conversation the daemon stopped is ready",
            );

            // SAFETY: the boot step resumes it with no click from the user.
            await threads.manager.recover();
            await threads.settle(async () => (await current())?.status === "done");
            assert.equal((await current())?.result, "Recovered the crash work.");
            assert.ok(resumed);
            assert.match(
              asks(resumed)[0] ?? "",
              /TASK-CRASH/,
              "the conversation kept its engine session",
            );

            assert.match(lastAsk(resumed), /check the current state of the files/i);
            await threads.settle(async () => (await db.undeliveredConversations()).length === 0);
            await threads.until(() => threads.manager.activity().length === 0);
            assert.deepEqual(threads.failures, []);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        console.log("conversations: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
