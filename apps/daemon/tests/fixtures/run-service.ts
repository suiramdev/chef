import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { defaultMissionLayout, type ThreadEvent, type Mission } from "@chef/domain";
import { Effect } from "effect";

import { runEngineTurn } from "../../src/agents/run";
import { makeGenerate } from "../../src/generation/generation";
import { attempt, runPromise } from "../../src/shared/errors";
import { AttachmentService } from "../../src/threads/attachment-service";
import { ThreadError } from "../../src/threads/errors";
import { PromptAssembler } from "../../src/threads/prompt-assembler";
import { RunService } from "../../src/threads/run-service";
import { createPantry, held, isolate, piAccounts, reply, scriptedPi } from "../controlled-pi";

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

class Runs {
  readonly events: ThreadEvent[] = [];
  readonly threads = new Map<ThreadEvent, string>();
  readonly failures: unknown[] = [];
  readonly service: RunService;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string) {
    this.service = new RunService({
      database,
      dataDirectory,
      callbacks: {
        publish: (event, threadId) => {
          this.events.push(event);
          this.threads.set(event, threadId);

          for (const wake of this.waiting.splice(0)) wake();
        },
        snapshotChanged: async () => undefined,
        reportError: (cause) => this.failures.push(cause),
      },
      generate: makeGenerate(database),
      attachments: new AttachmentService(database, dataDirectory),
      prompts: new PromptAssembler(database, dataDirectory),
      runTurn: runEngineTurn,
    });
  }

  async next<T extends ThreadEvent>(match: (event: ThreadEvent) => event is T): Promise<T> {
    for (;;) {
      const found = this.events.find(match);

      if (found) return found;
      assert.deepEqual(this.failures, []);
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  finished(missionId: string, threadId = missionId) {
    return this.next(
      (event): event is RunStatus =>
        event.type === "run-status" &&
        event.missionId === missionId &&
        this.threads.get(event) === threadId &&
        terminal.has(event.status),
    );
  }

  lifecycle(missionId: string, threadId = missionId) {
    return this.events.flatMap((event) => {
      if (event.missionId !== missionId || this.threads.get(event) !== threadId) return [];

      if (event.type === "message-start") return [`message-start:${event.role}`];
      if (event.type === "run-status") return [`run-status:${event.status}`];

      return event.type === "message-end" ? ["message-end"] : [];
    });
  }
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-run-service-")))),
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
            const project = (await database.snapshot()).projects.find(
              (item) => item.id === projectId,
            )!;

            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
            const agent = await accounts.resolve(agentAccountId);
            const runs = new Runs(database, dataDirectory);
            const mission = (name: string): Mission => ({
              id: randomUUID(),
              projectId,
              name,
              mode: "checkout",
              harnessId: agent.account.harnessId,
              agentAccountId,
              model: null,
              effort: null,
              approvalMode: "ask",
              workspaces: [],
              layout: defaultMissionLayout,
              lastActivityAt: new Date().toISOString(),
              lastReadAt: null,
              archivedAt: null,
              parentMissionId: null,
            });

            const reserve = (target: Mission, prompt: string, create = true, threadId?: string) =>
              runs.service.reserve(
                target,
                project,
                agent,
                prompt,
                { mentions: [], attachmentIds: [] },
                create,
                new Map(),
                threadId,
              );

            const completed = mission("Completed run");
            pi.script(reply("The flour is on the top shelf."));
            await reserve(completed, "Where is the flour?");

            const done = await runs.finished(completed.id);

            assert.equal(done.status, "completed", done.message ?? undefined);
            assert.deepEqual(runs.lifecycle(completed.id), [
              "message-start:user",
              "message-end",
              "run-status:preparing",
              "run-status:running",
              "message-start:assistant",
              "message-end",
              "run-status:completed",
            ]);

            const busy = mission("Held run");
            const hold = held();
            pi.script(hold.step);
            await reserve(busy, "Keep cooking.");
            await hold.reached;

            await assert.rejects(
              reserve(busy, "A second run.", false),
              (cause: unknown) =>
                cause instanceof ThreadError &&
                cause.message ===
                  "This thread already has an active run. Wait for it to finish or stop it first.",
            );

            assert.deepEqual(runs.service.activity(), [
              { missionId: busy.id, threadId: busy.id, status: "running" },
            ]);

            const second = await database.createThread(busy.id);
            assert.deepEqual(await database.missionThreads(busy.id), [busy.id, second]);

            const secondHold = held();
            pi.script(secondHold.step);
            await reserve(busy, "Second thread.", false, second);
            await secondHold.reached;

            assert.deepEqual(
              runs.service
                .activity()
                .map((entry) => entry.threadId)
                .sort(),
              [busy.id, second].sort(),
            );

            const primaryReplay = await database.threadReplay(busy.id, 0);
            const secondReplay = await database.threadReplay(second, 0);
            assert.equal(secondReplay.events[0]?.sequence, 1);
            assert.ok(
              secondReplay.events.some(
                (event) => event.type === "message-delta" && event.text === "Second thread.",
              ),
            );

            assert.ok(
              primaryReplay.events.every(
                (event) => event.type !== "message-delta" || event.text !== "Second thread.",
              ),
            );

            await runs.service.cancel(second);
            assert.equal((await runs.finished(busy.id, second)).status, "cancelled");
            assert.deepEqual(runs.service.activity(), [
              { missionId: busy.id, threadId: busy.id, status: "running" },
            ]);

            await runs.service.cancel(busy.id);

            assert.equal((await runs.finished(busy.id)).status, "cancelled");
            assert.deepEqual(runs.service.activity(), []);
            assert.deepEqual(runs.lifecycle(busy.id, second).slice(0, 4), [
              "message-start:user",
              "message-end",
              "run-status:preparing",
              "run-status:running",
            ]);

            assert.equal(runs.lifecycle(busy.id, second).at(-1), "run-status:cancelled");
            await assert.rejects(database.threadReplay(randomUUID(), 0), /Thread no longer exists/);
            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(runs.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "RunService completed a Pi run in order, rejected a busy Mission and cancelled a run.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
