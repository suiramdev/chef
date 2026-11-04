import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { defaultThreadLayout, type ConversationEvent, type Thread } from "@chef/domain";
import { Effect } from "effect";

import { runEngineTurn } from "../../src/agents";
import { ConversationError } from "../../src/conversations";
import { AttachmentService } from "../../src/conversations/AttachmentService";
import { makeGenerate } from "../../src/conversations/Generation";
import { PromptAssembler } from "../../src/conversations/PromptAssembler";
import { RunService } from "../../src/conversations/RunService";
import { attempt, runPromise } from "../../src/errors";
import { createPantry, held, isolate, piAccounts, reply, scriptedPi } from "../controlled-pi";

type RunStatus = Extract<ConversationEvent, { type: "run-status" }>;

const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

class Runs {
  readonly events: ConversationEvent[] = [];
  readonly failures: unknown[] = [];
  readonly service: RunService;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string) {
    this.service = new RunService({
      database,
      dataDirectory,
      callbacks: {
        publish: (event) => {
          this.events.push(event);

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

  async next<T extends ConversationEvent>(
    match: (event: ConversationEvent) => event is T,
  ): Promise<T> {
    for (;;) {
      const found = this.events.find(match);

      if (found) return found;
      assert.deepEqual(this.failures, []);
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  finished(threadId: string) {
    return this.next(
      (event): event is RunStatus =>
        event.type === "run-status" && event.threadId === threadId && terminal.has(event.status),
    );
  }

  lifecycle(threadId: string) {
    return this.events.flatMap((event) => {
      if (event.threadId !== threadId) return [];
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
            const thread = (name: string): Thread => ({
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
              layout: defaultThreadLayout,
              lastActivityAt: new Date().toISOString(),
              lastReadAt: null,
              archivedAt: null,
            });

            const reserve = (target: Thread, prompt: string) =>
              runs.service.reserve(
                target,
                project,
                agent,
                prompt,
                { mentions: [], attachmentIds: [] },
                true,
                new Map(),
              );

            const completed = thread("Completed run");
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

            const busy = thread("Held run");
            const hold = held();
            pi.script(hold.step);
            await reserve(busy, "Keep cooking.");
            await hold.reached;

            await assert.rejects(
              reserve(busy, "A second run."),
              (cause: unknown) =>
                cause instanceof ConversationError &&
                cause.message ===
                  "This Thread already has an active run. Wait for it to finish or stop it first.",
            );

            assert.deepEqual(runs.service.activity(), [{ threadId: busy.id, status: "running" }]);

            await runs.service.cancel(busy.id);

            assert.equal((await runs.finished(busy.id)).status, "cancelled");
            assert.deepEqual(runs.service.activity(), []);
            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(runs.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "RunService completed a Pi run in order, rejected a busy Thread and cancelled a run.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
