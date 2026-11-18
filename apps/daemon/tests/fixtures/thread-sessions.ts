import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { openDatabase } from "@chef/database";
import type { ApprovalMode, Mission, ThreadEvent } from "@chef/domain";
import {
  fauxProvider,
  fauxToolCall,
  type FauxResponseStep,
  type Message,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { LiveSessions } from "../../src/agents/live-sessions";
import { PiExtensions } from "../../src/engines/pi/extensions";
import { missionDeletion } from "../../src/missions/deletion";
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
  routeScriptedSteps,
  said,
  Threads,
} from "../controlled-pi";

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

// SAFETY: Pi runs an extension's factory once per session it opens and emits session_shutdown when Chef closes one, so this log counts the Pi sessions a thread opened and closed.
const sessionLog = `
const { appendFileSync } = require("node:fs");

module.exports = function (pi) {
  const id = Math.random().toString(36).slice(2);
  const record = (event) => appendFileSync(process.env.CHEF_SESSION_LOG, event + " " + id + "\\n");

  pi.on("session_start", () => record("start"));
  pi.on("session_shutdown", () => record("shutdown"));
};
`;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-thread-sessions-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const logFile = path.join(directory, "sessions.log");

        await mkdir(dataDirectory, { mode: 0o700 });
        process.env.CHEF_SESSION_LOG = logFile;

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const extensions = new PiExtensions({ dataDirectory, database });

            await mkdir(extensions.directory, { recursive: true });
            await writeFile(path.join(extensions.directory, "session-log.js"), sessionLog);

            const faux = fauxProvider({
              provider: "faux",
              models: [{ id: "m1" }, { id: "m2" }],
              tokenSize: { min: 100_000, max: 100_000 },
            });

            const pi = { provider: faux.provider, ...routeScriptedSteps(faux) };
            const { accounts, agentAccountId } = await piAccounts(
              database,
              dataDirectory,
              pi,
              extensions,
            );

            const projectId = await database.createProject("Pantry", [repository]);
            const threads = new Threads(database, dataDirectory, accounts, {
              sessions: new LiveSessions(),
            });

            const sessions = async () => {
              const lines = (await readFile(logFile, "utf8").catch(() => ""))
                .split("\n")
                .filter(Boolean);

              return {
                opened: lines.filter((line) => line.startsWith("start ")).length,
                closed: lines.filter((line) => line.startsWith("shutdown ")).length,
              };
            };

            const eventually = async (ready: () => Promise<boolean>, what: string) => {
              const deadline = Date.now() + 30_000;

              while (!(await ready())) {
                if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
                await delay(20);
              }
            };

            // SAFETY: the model's view of the conversation; a reused session must still carry the earlier turns.
            const seen: string[][] = [];
            const answer =
              (text: string): FauxResponseStep =>
              (context) => {
                seen.push(
                  context.messages.flatMap((message: Message) =>
                    message.role === "user" ? [said(message)] : [],
                  ),
                );

                return reply(text);
              };

            const idle = () => threads.until(() => threads.manager.activity().length === 0);

            // SAFETY: the parent run is the one that recorded the user's message; a delegated child reports its own status under the same Mission.
            const runEnded = async (after: number): Promise<RunStatus> => {
              const start = await threads.next(
                (event): event is Extract<ThreadEvent, { type: "message-start" }> =>
                  event.type === "message-start" &&
                  event.role === "user" &&
                  threads.events.indexOf(event) >= after,
              );

              return threads.next(
                (event): event is RunStatus =>
                  event.type === "run-status" &&
                  event.runId === start.runId &&
                  terminal.has(event.status),
              );
            };

            const send = async (
              mission: Pick<Mission, "id">,
              prompt: string,
              options: { readonly model?: string; readonly approvalMode?: ApprovalMode } = {},
            ) => {
              await idle();
              const after = threads.events.length;

              await threads.manager.send({
                type: "send-message",
                missionId: mission.id,
                prompt,
                model: options.model ?? fauxModel,
                effort: null,
                approvalMode: options.approvalMode ?? "auto",
                context: { mentions: [], attachmentIds: [] },
              });

              return after;
            };

            const completed = async (after: number) => {
              const status = await runEnded(after);

              assert.equal(status.status, "completed", status.message ?? undefined);

              return status.runId;
            };

            pi.script(answer("One."));
            const mission = await threads.start(projectId, agentAccountId, "auto", "Taste one.");
            await completed(0);
            assert.deepEqual(await sessions(), { opened: 1, closed: 0 });

            // SAFETY: the second message reuses the open session, and its approvals still reach the user.
            pi.script(act(bash("plate", "echo plated")), answer("Two."));
            let after = await send(mission, "Taste two.", { approvalMode: "ask" });
            const plate = await threads.approval("plate");

            await threads.manager.respond(mission.id, plate.approvalId, "allow");
            await completed(after);
            assert.ok(seen.at(-1)?.[0]?.includes("Taste one."), "the model lost the first turn");
            assert.deepEqual(await sessions(), { opened: 1, closed: 0 });

            // SAFETY: Stop ends the turn without closing the session; the next message continues in it.
            const stopped = held();

            pi.script(stopped.step);
            after = await send(mission, "Taste three.");
            await stopped.reached;
            await threads.manager.cancel(mission.id);
            assert.equal((await runEnded(after)).status, "cancelled");

            pi.script(answer("Four."));
            after = await send(mission, "Taste four.");
            await completed(after);
            assert.deepEqual(await sessions(), { opened: 1, closed: 0 });

            // SAFETY: the delegate tool, built when the session opened, reaches the run holding the session now.
            pi.script(
              act(
                fauxToolCall("delegate", { task: "Count the jars.", tools: ["Read"] }, { id: "d" }),
              ),
              reply("Twelve jars."),
              answer("The helper counted twelve jars."),
            );

            after = await send(mission, "Ask a helper.", { approvalMode: "ask" });
            const delegation = await threads.approval("d");

            await threads.manager.respond(mission.id, delegation.approvalId, "allow");
            const delegating = await completed(after);

            assert.ok(
              threads.events.some(
                (event) =>
                  event.type === "run-status" &&
                  event.status === "completed" &&
                  event.runId !== delegating &&
                  threads.events.indexOf(event) >= after,
              ),
              "the delegated child run never completed",
            );

            assert.deepEqual(await sessions(), { opened: 1, closed: 0 });

            // SAFETY: Pi puts AGENTS.md in the system prompt when it opens a session; an edit to it reopens the session so the model reads the new text.
            const recipe = "Always taste before plating.";
            let instructed = false;

            await writeFile(path.join(repository.repositoryPath, "AGENTS.md"), recipe);
            pi.script((context) => {
              instructed = JSON.stringify(context).includes(recipe);

              return reply("Tasted.");
            });

            after = await send(mission, "Taste with the recipe.");
            await completed(after);
            assert.ok(instructed, "the model never saw the edited AGENTS.md");
            assert.deepEqual(await sessions(), { opened: 2, closed: 1 });

            // SAFETY: another model needs another session; the old one closes.
            pi.script(answer("Five."));
            after = await send(mission, "Taste five.", { model: "faux/m2" });
            const fifth = await completed(after);
            assert.deepEqual(await sessions(), { opened: 3, closed: 2 });

            // SAFETY: rewinding closes the session holding the dropped turns; the next message reopens it at the rewind point.
            pi.script(answer("Six."));
            after = await send(mission, "Taste six.", { model: "faux/m2" });
            await completed(after);
            await idle();

            const sixth = (await database.threadReplay(mission.id, 0)).events.find(
              (event) =>
                event.type === "message-start" &&
                event.role === "assistant" &&
                event.runId === fifth,
            );

            assert.ok(sixth?.type === "message-start");
            await threads.manager.rewind(mission.id, mission.id, sixth.messageId);
            assert.deepEqual(await sessions(), { opened: 3, closed: 3 });

            pi.script(answer("Seven."));
            after = await send(mission, "Taste seven.", { model: "faux/m2" });
            await completed(after);
            assert.ok(!seen.at(-1)?.some((text) => text.includes("Taste six.")));
            assert.deepEqual(await sessions(), { opened: 4, closed: 3 });

            // SAFETY: deleting the Mission closes its thread's idle session.
            await idle();
            await runPromise(
              missionDeletion(
                database,
                dataDirectory,
                new AbortController().signal,
                (action, cause) => threads.failures.push(new Error(action, { cause })),
                (missionIds) => threads.manager.discardSessions(missionIds),
              ).deleteMissions([mission.id], () => database.deleteMissions([mission.id], "any")),
            );

            assert.deepEqual(await sessions(), { opened: 4, closed: 4 });

            // SAFETY: an unused session closes on its own once it idles out.
            const idling = new Threads(database, dataDirectory, accounts, {
              sessions: new LiveSessions({ idleMs: 50 }),
            });

            pi.script(answer("Idle."));
            const quiet = await idling.start(projectId, agentAccountId, "auto", "Taste idle.");
            await idling.completed(quiet);
            await eventually(
              async () => (await sessions()).closed === 5,
              "the idle session to close",
            );

            assert.deepEqual(await sessions(), { opened: 5, closed: 5 });

            // SAFETY: the daemon closing its threads closes every session they kept.
            pi.script(answer("Last."));
            const last = await threads.start(projectId, agentAccountId, "auto", "Taste last.");
            await threads.completed(last);
            assert.deepEqual(await sessions(), { opened: 6, closed: 5 });

            await threads.manager.close();
            await idling.manager.close();
            assert.deepEqual(await sessions(), { opened: 6, closed: 6 });

            assert.deepEqual(threads.failures, []);
            assert.deepEqual(idling.failures, []);
            assert.equal(pi.unanswered(), 0);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "A thread kept one Pi session across messages, Stop, approvals and delegation, and closed it on a model change, rewind, deletion, idle timeout and shutdown.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
