import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { type ThreadEvent, type Mission } from "@chef/domain";
import { Effect } from "effect";

import { runEngineTurn } from "../../src/agents/run";
import { makeGenerate } from "../../src/generation/generation";
import { attempt, runPromise } from "../../src/shared/errors";
import { AttachmentService } from "../../src/threads/attachment-service";
import { ThreadError } from "../../src/threads/errors";
import { PromptAssembler } from "../../src/threads/prompt-assembler";
import { RunService } from "../../src/threads/run-service";
import {
  createPantry,
  held,
  isolate,
  agentAccounts,
  reply,
  scriptedAgent,
} from "../controlled-agent";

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

            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const resolved = await accounts.resolve(agentAccountId);
            const runs = new Runs(database, dataDirectory);
            const mission = (name: string): Mission => ({
              id: randomUUID(),
              projectId,
              name,
              mode: "checkout",
              harnessId: resolved.account.harnessId,
              agentAccountId,
              model: null,
              effort: null,
              approvalMode: "ask",
              workspaces: [],
              lastActivityAt: new Date().toISOString(),
              lastReadAt: null,
              archivedAt: null,
              parentMissionId: null,
              ownerBotId: null,
              startedFrom: null,
            });

            const reserve = (target: Mission, prompt: string, create = true) =>
              runs.service.reserve(
                target,
                project,
                resolved,
                prompt,
                { mentions: [], attachmentIds: [] },
                create,
                new Map(),
              );

            const completed = mission("Completed run");
            agent.script(reply("The flour is on the top shelf."));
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
            agent.script(hold.step);
            await reserve(busy, "Keep cooking.");
            await hold.reached;

            await assert.rejects(
              reserve(busy, "A second run.", false),
              (cause: unknown) =>
                cause instanceof ThreadError &&
                cause.message ===
                  "This conversation already has an active run. Wait for it to finish or stop it first.",
            );

            const [working, ...others] = runs.service.activity();

            assert.ok(working?.startedAt, "a working run says when it started");
            assert.ok(Date.parse(working.startedAt) <= Date.now());
            assert.deepEqual(others, []);
            assert.deepEqual(working, {
              missionId: busy.id,
              threadId: busy.id,
              status: "running",
              startedAt: working.startedAt,
            });

            assert.deepEqual(await database.missionThreads(busy.id), [busy.id]);

            await runs.service.cancel(busy.id);

            assert.equal((await runs.finished(busy.id)).status, "cancelled");
            assert.deepEqual(runs.service.activity(), []);
            await assert.rejects(database.threadReplay(randomUUID(), 0), /Thread no longer exists/);
            assert.equal(agent.unanswered(), 0);
            assert.deepEqual(runs.failures, []);
            await runs.service.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "RunService completed a Chef run in order, rejected a busy Mission and cancelled a run.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
