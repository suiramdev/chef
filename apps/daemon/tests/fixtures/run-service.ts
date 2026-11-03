import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import { defaultThreadLayout, type ConversationEvent, type Thread } from "@chef/domain";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { runEngineTurn } from "../../src/agents";
import { ConversationError } from "../../src/conversations";
import { AttachmentService } from "../../src/conversations/AttachmentService";
import { makeGenerate } from "../../src/conversations/Generation";
import { PromptAssembler } from "../../src/conversations/PromptAssembler";
import { RunService } from "../../src/conversations/RunService";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { startMessage, text, type ControlledScenario } from "../controlled-claude";

const execute = promisify(execFile);
const executable = process.argv[2]!;

type RunStatus = Extract<ConversationEvent, { type: "run-status" }>;

const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

class Runs {
  readonly events: ConversationEvent[] = [];
  readonly conversations = new Map<ConversationEvent, string>();
  readonly failures: unknown[] = [];
  readonly service: RunService;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string) {
    this.service = new RunService({
      database,
      dataDirectory,
      callbacks: {
        publish: (event, conversationId) => {
          this.events.push(event);
          this.conversations.set(event, conversationId);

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

  finished(threadId: string, conversationId = threadId) {
    return this.next(
      (event): event is RunStatus =>
        event.type === "run-status" &&
        event.threadId === threadId &&
        this.conversations.get(event) === conversationId &&
        terminal.has(event.status),
    );
  }

  lifecycle(threadId: string, conversationId = threadId) {
    return this.events.flatMap((event) => {
      if (event.threadId !== threadId || this.conversations.get(event) !== conversationId)
        return [];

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
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|GIT_)/i.test(key)) delete process.env[key];

        Object.assign(process.env, {
          HOME: directory,
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
        });

        const checkout = path.join(directory, "pantry");
        await mkdir(checkout);
        const git = (...args: string[]) => execute("git", ["-C", checkout, ...args]);

        await git("init", "--initial-branch=main");
        await git(
          "-c",
          "user.name=Chef",
          "-c",
          "user.email=chef@example.invalid",
          "commit",
          "--allow-empty",
          "-m",
          "Initial",
        );

        const repository = await inspectRepository(checkout);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const snapshot = await database.snapshot();
            const project = snapshot.projects.find((item) => item.id === projectId)!;
            const agentAccountId = snapshot.agentAccounts.find(
              (account) => account.harnessId === "claude" && account.configDirectory === null,
            )!.id;

            assert.ok(
              await database.setAgentAccountRuntime({
                agentAccountId,
                binaryPath: executable,
                launchArguments: [],
                autoCompactWindow: null,
              }),
            );

            const agent = await new AgentAccountManager(database, dataDirectory).resolve(
              agentAccountId,
            );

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
              fastMode: false,
              approvalMode: "ask",
              planMode: false,
              workspaces: [],
              layout: defaultThreadLayout,
              lastActivityAt: new Date().toISOString(),
              lastReadAt: null,
              archivedAt: null,
            });

            const reserve = (
              target: Thread,
              scenario: ControlledScenario,
              create = true,
              conversationId?: string,
            ) =>
              runs.service.reserve(
                target,
                project,
                agent,
                JSON.stringify(scenario),
                { mentions: [], attachmentIds: [] },
                create,
                new Map(),
                conversationId,
              );

            const completed = thread("Completed run");
            await reserve(completed, {
              steps: [startMessage("msg-done"), text("The flour is on the top shelf.")],
            });

            assert.equal((await runs.finished(completed.id)).status, "completed");
            assert.deepEqual(runs.lifecycle(completed.id), [
              "message-start:user",
              "message-end",
              "run-status:preparing",
              "run-status:running",
              "message-start:assistant",
              "message-end",
              "run-status:completed",
            ]);

            const held = thread("Held run");
            await reserve(held, { holdOpen: true, steps: [text("Still working.")] });
            await runs.next(
              (event): event is Extract<ConversationEvent, { type: "message-start" }> =>
                event.type === "message-start" &&
                event.role === "assistant" &&
                event.threadId === held.id,
            );

            await assert.rejects(
              reserve(held, { steps: [text("A second run.")] }, false),
              (cause: unknown) =>
                cause instanceof ConversationError &&
                cause.message ===
                  "This chat already has an active run. Wait for it to finish or stop it first.",
            );

            assert.deepEqual(runs.service.activity(), [
              { threadId: held.id, conversationId: held.id, status: "running" },
            ]);

            const second = await database.createConversation(held.id);
            assert.deepEqual(await database.threadConversations(held.id), [held.id, second]);

            await reserve(
              held,
              { holdOpen: true, steps: [startMessage("msg-second"), text("Second chat.")] },
              false,
              second,
            );

            await runs.next(
              (event): event is Extract<ConversationEvent, { type: "message-delta" }> =>
                event.type === "message-delta" &&
                event.text === "Second chat." &&
                runs.conversations.get(event) === second,
            );

            assert.deepEqual(
              runs.service
                .activity()
                .map((entry) => entry.conversationId)
                .sort(),
              [held.id, second].sort(),
            );

            const primaryReplay = await database.conversationReplay(held.id, 0);
            const secondReplay = await database.conversationReplay(second, 0);
            assert.equal(secondReplay.events[0]?.sequence, 1);
            assert.ok(
              secondReplay.events.some(
                (event) => event.type === "message-delta" && event.text === "Second chat.",
              ),
            );

            assert.ok(
              primaryReplay.events.every(
                (event) => event.type !== "message-delta" || event.text !== "Second chat.",
              ),
            );

            await runs.service.cancel(second);
            assert.equal((await runs.finished(held.id, second)).status, "cancelled");
            assert.deepEqual(runs.service.activity(), [
              { threadId: held.id, conversationId: held.id, status: "running" },
            ]);

            await runs.service.cancel(held.id);
            const cancelled = await runs.finished(held.id);

            assert.equal(cancelled.status, "cancelled");
            assert.deepEqual(runs.service.activity(), []);
            assert.deepEqual(runs.lifecycle(held.id, second), [
              "message-start:user",
              "message-end",
              "run-status:preparing",
              "run-status:running",
              "message-start:assistant",
              "message-end",
              "run-status:cancelled",
            ]);

            await assert.rejects(
              database.conversationReplay(randomUUID(), 0),
              /Conversation no longer exists/,
            );

            assert.deepEqual(runs.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "RunService completed a run in order, rejected a busy Thread and cancelled a run.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
