import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { openDatabase } from "@chef/database";
import type { ApprovalMode, Mission, ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import { LiveSessions } from "../../src/agents/live-sessions";
import { missionDeletion } from "../../src/missions/deletion";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  createPantry,
  fakeModel,
  held,
  isolate,
  agentAccounts,
  reply,
  scriptedAgent,
  said,
  terminal,
  Threads,
  type RunStatus,
} from "../controlled-agent";
import { type ModelStep, type Message } from "../fake-agent/model";

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-thread-sessions-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const logFile = path.join(directory, "sessions.log");
        const holdFile = path.join(directory, "hold");

        await mkdir(dataDirectory, { mode: 0o700 });
        process.env.FAKE_AGENT_LOG = logFile;
        process.env.FAKE_AGENT_HOLD = holdFile;

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const projectId = await database.createProject("Pantry", [repository]);
            const kept = new LiveSessions();
            const threads = new Threads(database, dataDirectory, accounts, { sessions: kept });

            const logged = async () =>
              (await readFile(logFile, "utf8").catch(() => "")).split("\n").filter(Boolean);

            const count = async (event: string) =>
              (await logged()).filter((line) => line.startsWith(`${event} `)).length;

            const sessions = async () => ({
              opened: await count("start"),
              closed: await count("shutdown"),
            });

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
              (text: string): ModelStep =>
              (context) => {
                seen.push(
                  context.messages.flatMap((message: Message) =>
                    message.role === "user" ? [said(message)] : [],
                  ),
                );

                return reply(text);
              };

            const idle = () => threads.until(() => threads.manager.activity().length === 0);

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
                model: options.model ?? fakeModel,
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

            agent.script(answer("One."));
            const mission = await threads.start(projectId, agentAccountId, "auto", "Taste one.");
            await completed(0);
            assert.deepEqual(await sessions(), { opened: 1, closed: 0 });

            agent.script(act(bash("plate", "echo plated")), answer("Two."));
            let after = await send(mission, "Taste two.", { approvalMode: "ask" });
            const plate = await threads.approval("plate");

            await threads.manager.respond(mission.id, plate.approvalId, "allow");
            await completed(after);
            assert.ok(seen.at(-1)?.[0]?.includes("Taste one."), "the model lost the first turn");
            assert.deepEqual(
              await sessions(),
              { opened: 1, closed: 0 },
              "the second message, with an approval, didn't reuse the session",
            );

            const stopped = held();

            agent.script(stopped.step);
            after = await send(mission, "Taste three.");
            await stopped.reached;
            await threads.manager.cancel(mission.id);
            assert.equal((await runEnded(after)).status, "cancelled");

            agent.script(answer("Four."));
            after = await send(mission, "Taste four.");
            await completed(after);
            assert.deepEqual(
              await sessions(),
              { opened: 1, closed: 0 },
              "Stop closed the kept session",
            );

            const recipe = "Always taste before plating.";
            let instructed = false;

            await writeFile(path.join(repository.repositoryPath, "AGENTS.md"), recipe);
            agent.script((context) => {
              instructed = JSON.stringify(context).includes(recipe);

              return reply("Tasted.");
            });

            after = await send(mission, "Taste with the recipe.");
            await completed(after);
            assert.ok(instructed, "the model never saw the edited AGENTS.md");
            assert.deepEqual(
              await sessions(),
              { opened: 2, closed: 1 },
              "an AGENTS.md edit didn't reopen the session",
            );

            agent.script(answer("Five."));
            after = await send(mission, "Taste five.", { model: "opencode/m2" });
            const fifth = await completed(after);
            assert.deepEqual(
              await sessions(),
              { opened: 3, closed: 2 },
              "a model change kept the old session",
            );

            agent.script(answer("Six."));
            after = await send(mission, "Taste six.", { model: "opencode/m2" });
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
            assert.deepEqual(
              await sessions(),
              { opened: 3, closed: 3 },
              "rewinding kept the session holding the dropped turns",
            );

            agent.script(answer("Seven."));
            after = await send(mission, "Taste seven.", { model: "opencode/m2" });
            await completed(after);
            assert.ok(!seen.at(-1)?.some((text) => text.includes("Taste six.")));
            assert.deepEqual(await sessions(), { opened: 4, closed: 3 });

            await idle();
            agent.script(answer("Plated."));
            const plated = await threads.manager.start({
              type: "start-mission",
              projectId,
              agentAccountId,
              model: fakeModel,
              effort: null,
              approvalMode: "auto",
              mode: "worktree",
              prompt: "Taste in a worktree.",
              context: { mentions: [], attachmentIds: [] },
            });

            await threads.completed(plated);
            const worktrees = path.join(dataDirectory, "worktrees", plated.id);

            assert.ok(
              (await logged()).some(
                (line) => line.startsWith("start ") && line.includes(worktrees),
              ),
              "the worktree Mission's session didn't run in its worktree",
            );

            const deleted = [mission.id, plated.id];

            await runPromise(
              missionDeletion(
                database,
                dataDirectory,
                new AbortController().signal,
                (action, cause) => threads.failures.push(new Error(action, { cause })),
                (missionIds) => kept.discardMissions(missionIds),
              ).deleteMissions(deleted, () => database.deleteMissions(deleted, "any")),
            );

            assert.deepEqual(
              await sessions(),
              { opened: 5, closed: 5 },
              "Mission deletion left a session open",
            );

            assert.equal(
              await count("orphaned"),
              0,
              "a session closed after its worktree had moved",
            );

            const idling = new Threads(database, dataDirectory, accounts, {
              sessions: new LiveSessions({ idleMs: 50 }),
            });

            agent.script(answer("Idle."));
            const quiet = await idling.start(projectId, agentAccountId, "auto", "Taste idle.");
            await idling.completed(quiet);
            await eventually(
              async () => (await sessions()).closed === 6,
              "the idle session to close",
            );

            assert.deepEqual(await sessions(), { opened: 6, closed: 6 });

            await writeFile(holdFile, "");
            const opening = await threads.start(
              projectId,
              agentAccountId,
              "auto",
              "Taste while opening.",
            );

            await eventually(async () => (await count("held")) === 1, "a session to start opening");
            const stopping = threads.manager.cancel(opening.id);

            await rm(holdFile);
            await stopping;
            assert.equal((await threads.ended(opening.id)).status, "cancelled");
            assert.deepEqual(
              await sessions(),
              { opened: 7, closed: 7 },
              "Stop while the session opened left it open",
            );

            agent.script(answer("Last."));
            const last = await threads.start(projectId, agentAccountId, "auto", "Taste last.");
            await threads.completed(last);
            assert.deepEqual(await sessions(), { opened: 8, closed: 7 });

            await threads.manager.close();
            await idling.manager.close();
            assert.deepEqual(
              await sessions(),
              { opened: 8, closed: 8 },
              "closing the daemon's threads left a session open",
            );

            assert.deepEqual(threads.failures, []);
            assert.deepEqual(idling.failures, []);
            assert.equal(agent.unanswered(), 0);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "A thread kept one agent session across messages, Stop and approvals, and closed it on a model change, rewind, deletion, idle timeout, Stop while opening and shutdown.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
