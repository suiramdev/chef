import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import {
  defaultConversationSettings,
  defaultThreadLayout,
  type ConversationEvent,
  type Thread,
} from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { ConversationError, ConversationManager } from "../../src/conversations";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { startMessage, text, type ControlledScenario } from "../controlled-claude";

const execute = promisify(execFile);
// SAFETY: prompt-queue.test.ts passes the Claude, Codex and Pi executables in this order.
const [claude, codex, pi] = process.argv.slice(2) as [string, string, string];

type EngineHarness = Parameters<AgentAccountManager["create"]>[0];

type MessageStart = Extract<ConversationEvent, { type: "message-start" }>;

const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

class Conversations {
  readonly events: ConversationEvent[] = [];
  readonly failures: unknown[] = [];
  readonly manager: ConversationManager;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string) {
    this.manager = new ConversationManager(
      database,
      dataDirectory,
      new AgentAccountManager(database, dataDirectory),
      {
        publish: (event) => {
          this.events.push(event);
          this.wake();
        },
        snapshotChanged: async () => this.wake(),
        reportError: (cause) => this.failures.push(cause),
      },
    );
  }

  private wake() {
    for (const wake of this.waiting.splice(0)) wake();
  }

  async until(ready: () => boolean): Promise<void> {
    while (!ready()) {
      assert.deepEqual(this.failures, []);
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  async next<T extends ConversationEvent>(
    match: (event: ConversationEvent) => event is T,
  ): Promise<T> {
    let found: T | undefined;

    await this.until(() => (found = this.events.find(match)) !== undefined);

    return found!;
  }

  outcomes(threadId: string) {
    return this.events.flatMap((event) =>
      event.type === "run-status" && event.threadId === threadId && terminal.has(event.status)
        ? [event.status]
        : [],
    );
  }

  userPrompts(threadId: string) {
    const starts = new Set(
      this.events.flatMap((event) =>
        event.type === "message-start" && event.role === "user" && event.threadId === threadId
          ? [event.messageId]
          : [],
      ),
    );

    return this.events.flatMap((event) =>
      event.type === "message-delta" && starts.has(event.messageId) ? [event.text] : [],
    );
  }

  queued(threadId: string) {
    const queue = this.manager.queues().find((item) => item.threadId === threadId);

    return { paused: queue?.paused ?? false, prompts: queue?.prompts.map((item) => item.prompt) };
  }
}

function bash(callId: string, command: string): ControlledScenario["steps"][number] {
  return {
    type: "control_request",
    request_id: randomUUID(),
    request: {
      subtype: "can_use_tool",
      tool_name: "Bash",
      tool_use_id: callId,
      input: { command, description: "Controlled command" },
      permission_suggestions: [],
      matched_ask_rule: { source: "flagSettings", tool_name: "Bash" },
    },
  };
}

const reply = (answer: string): ControlledScenario => ({
  steps: [startMessage(`msg-${randomUUID()}`), text(answer)],
});

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-prompt-queue-")))),
    (directory) =>
      attempt(async () => {
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|CODEX_|GIT_|PI_)/i.test(key)) delete process.env[key];

        const codexHome = path.join(directory, "codex-home");
        const codexLog = path.join(directory, "codex.jsonl");
        const piLog = path.join(directory, "pi.jsonl");
        const temporary = path.join(directory, "tmp");

        for (const created of [codexHome, temporary]) await mkdir(created);

        Object.assign(process.env, {
          HOME: directory,
          TMPDIR: temporary,
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
          CODEX_HOME: codexHome,
          CHEF_CODEX_FIXTURE_SCENARIO: "hang",
          CHEF_CODEX_FIXTURE_LOG: codexLog,
          CHEF_PI_LOG: piLog,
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
        const filename = path.join(directory, "chef.sqlite");
        let database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            assert.deepEqual(
              (await database.snapshot()).conversationSettings,
              defaultConversationSettings,
            );

            assert.equal(defaultConversationSettings.busyDelivery, "queue");
            await database.setConversationSettings({ busyDelivery: "steer" });
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            assert.deepEqual((await database.snapshot()).conversationSettings, {
              busyDelivery: "steer",
            });

            const projectId = await database.createProject("Pantry", [repository]);
            const accounts = new AgentAccountManager(database, dataDirectory);
            const accountOf = async (harnessId: EngineHarness, executable: string) => {
              const existing = (await database.snapshot()).agentAccounts.find(
                (account) => account.harnessId === harnessId && account.configDirectory === null,
              );

              const agentAccountId =
                existing?.id ?? (await accounts.create(harnessId, harnessId.toUpperCase()));

              assert.ok(
                await database.setAgentAccountRuntime({
                  agentAccountId,
                  binaryPath: executable,
                  launchArguments: [],
                  autoCompactWindow: null,
                }),
              );

              return agentAccountId;
            };

            const claudeAccountId = await accountOf("claude", claude);
            const codexAccountId = await accountOf("codex", codex);
            const piAccountId = await accountOf("pi", pi);
            const conversations = new Conversations(database, dataDirectory);
            const { manager } = conversations;

            const namedThreadWithFinishedRun = async (
              harnessId: EngineHarness,
              agentAccountId: string,
            ): Promise<Thread> => {
              const thread: Thread = {
                id: randomUUID(),
                projectId,
                name: `${harnessId} kitchen`,
                mode: "checkout",
                harnessId,
                agentAccountId,
                model: null,
                effort: null,
                fastMode: false,
                approvalMode: "auto",
                planMode: false,
                workspaces: [],
                layout: defaultThreadLayout,
                lastActivityAt: new Date().toISOString(),
                lastReadAt: null,
                archivedAt: null,
              };

              const runId = randomUUID();
              await database.beginConversationRun(thread, runId, "Seed", true, {
                mentions: [],
                attachmentIds: [],
              });

              await database.appendConversationEvent({
                threadId: thread.id,
                runId,
                type: "run-status",
                status: "completed",
                message: null,
              });

              return thread;
            };

            const message = (
              thread: Thread,
              prompt: string,
              delivery?: SendMessageCommand["delivery"],
            ): SendMessageCommand => ({
              type: "send-message",
              threadId: thread.id,
              prompt,
              model: null,
              effort: null,
              fastMode: false,
              approvalMode: thread.harnessId === "claude" ? "ask" : "auto",
              context: { mentions: [], attachmentIds: [] },
              delivery,
            });

            const assistantStarted = (threadId: string, after: number) =>
              conversations.next(
                (event): event is MessageStart =>
                  event.type === "message-start" &&
                  event.role === "assistant" &&
                  event.threadId === threadId &&
                  conversations.events.indexOf(event) >= after,
              );

            const kitchen = await namedThreadWithFinishedRun("claude", claudeAccountId);
            const first = JSON.stringify({
              decision: "allow",
              steps: [bash("install", "npm install")],
            });

            const second = JSON.stringify(reply("Second turn."));
            const third = JSON.stringify(reply("Third turn."));
            const dropped = JSON.stringify(reply("Never sent."));

            assert.equal(await manager.send(message(kitchen, first)), "started");
            const approval = await conversations.next(
              (event): event is Extract<ConversationEvent, { type: "approval-requested" }> =>
                event.type === "approval-requested" && event.threadId === kitchen.id,
            );

            assert.equal(await manager.send(message(kitchen, second, "queue")), "queued");
            assert.equal(await manager.send(message(kitchen, third, "steer")), "queued");
            assert.equal(await manager.send(message(kitchen, dropped)), "queued");
            assert.deepEqual(conversations.queued(kitchen.id), {
              paused: false,
              prompts: [second, third, dropped],
            });

            const droppedId = manager
              .queues()
              .find((item) => item.threadId === kitchen.id)!
              .prompts.at(-1)!.id;

            await assert.rejects(
              manager.steerQueued(kitchen.id, droppedId),
              (cause: unknown) =>
                cause instanceof ConversationError &&
                cause.message === "This agent can't take messages mid-response.",
            );

            assert.deepEqual(conversations.queued(kitchen.id).prompts, [second, third, dropped]);
            await manager.removeQueued(kitchen.id, droppedId);
            await assert.rejects(manager.removeQueued(kitchen.id, droppedId), ConversationError);
            assert.deepEqual(conversations.queued(kitchen.id).prompts, [second, third]);

            await manager.respond(kitchen.id, approval.approvalId, "allow");
            await conversations.until(() => conversations.outcomes(kitchen.id).length === 3);

            assert.deepEqual(conversations.outcomes(kitchen.id), [
              "completed",
              "completed",
              "completed",
            ]);

            assert.deepEqual(conversations.userPrompts(kitchen.id), [first, second, third]);
            assert.deepEqual(manager.queues(), []);

            const pantry = await namedThreadWithFinishedRun("claude", claudeAccountId);
            const held = JSON.stringify({ holdOpen: true, steps: [text("Still working.")] });
            const waiting = JSON.stringify(reply("After the stop."));
            const later = JSON.stringify(reply("After the resumed turn."));

            assert.equal(await manager.send(message(pantry, held)), "started");
            await assistantStarted(pantry.id, 0);
            assert.equal(await manager.send(message(pantry, waiting)), "queued");
            assert.equal(await manager.send(message(pantry, later)), "queued");

            await manager.cancel(pantry.id);
            await conversations.until(() => conversations.queued(pantry.id).paused);

            assert.deepEqual(conversations.outcomes(pantry.id), ["cancelled"]);
            assert.deepEqual(conversations.queued(pantry.id), {
              paused: true,
              prompts: [waiting, later],
            });

            const waitingId = manager.queues().find((item) => item.threadId === pantry.id)!
              .prompts[0]!.id;

            assert.equal(await manager.steerQueued(pantry.id, waitingId), "started");
            await conversations.until(() => conversations.outcomes(pantry.id).length === 2);

            assert.deepEqual(conversations.outcomes(pantry.id), ["cancelled", "completed"]);
            assert.deepEqual(conversations.queued(pantry.id), { paused: true, prompts: [later] });

            await manager.resumeQueued(pantry.id);
            await conversations.until(() => conversations.outcomes(pantry.id).length === 3);

            assert.deepEqual(conversations.outcomes(pantry.id), [
              "cancelled",
              "completed",
              "completed",
            ]);

            assert.deepEqual(conversations.userPrompts(pantry.id), [held, waiting, later]);
            assert.deepEqual(manager.queues(), []);

            const cleared = JSON.stringify(reply("Never sent after clearing."));

            const restarted = conversations.events.length;

            assert.ok(
              ["started", "queued"].includes(await manager.send(message(pantry, held))),
              "A prompt sent while the previous run is still leaving the Thread starts or queues.",
            );

            await assistantStarted(pantry.id, restarted);
            assert.equal(await manager.send(message(pantry, cleared)), "queued");
            await manager.cancel(pantry.id);
            await conversations.until(() => conversations.queued(pantry.id).paused);
            await manager.clearQueued(pantry.id);

            assert.deepEqual(manager.queues(), []);
            assert.deepEqual(conversations.outcomes(pantry.id), [
              "cancelled",
              "completed",
              "completed",
              "cancelled",
            ]);

            const scullery = await namedThreadWithFinishedRun("claude", claudeAccountId);
            const failing = JSON.stringify({
              decision: "allow",
              steps: [bash("check", "npm test")],
              result: {
                subtype: "error_during_execution",
                is_error: true,
                result: "Controlled failure.",
              },
            });

            const afterFailure = JSON.stringify(reply("Waits after the failure."));

            assert.equal(await manager.send(message(scullery, failing)), "started");
            const failingApproval = await conversations.next(
              (event): event is Extract<ConversationEvent, { type: "approval-requested" }> =>
                event.type === "approval-requested" && event.threadId === scullery.id,
            );

            assert.equal(await manager.send(message(scullery, afterFailure)), "queued");
            await manager.respond(scullery.id, failingApproval.approvalId, "allow");
            await conversations.until(() => conversations.queued(scullery.id).paused);

            assert.deepEqual(conversations.outcomes(scullery.id), ["failed"]);
            assert.deepEqual(conversations.queued(scullery.id), {
              paused: true,
              prompts: [afterFailure],
            });

            await manager.clearQueued(scullery.id);

            const piThread = await namedThreadWithFinishedRun("pi", piAccountId);
            const piHeld = JSON.stringify({
              steps: [
                {
                  type: "message_update",
                  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
                  assistantMessageEvent: {
                    type: "text_delta",
                    contentIndex: 0,
                    delta: "Using npm.",
                  },
                },
                { await: "abort" },
              ],
            });

            assert.equal(await manager.send(message(piThread, piHeld)), "started");
            await assistantStarted(piThread.id, 0);
            assert.equal(await manager.send(message(piThread, "Use pnpm.", "steer")), "steered");

            // SAFETY: controlled-pi.mjs logs each RPC command it receives as one JSON object per line.
            const piLogged = (await readFile(piLog, "utf8"))
              .split("\n")
              .filter(Boolean)
              .map((line) => JSON.parse(line) as { type?: string; message?: string });

            assert.deepEqual(
              piLogged.flatMap((entry) => (entry.type === "steer" ? [entry.message] : [])),
              ["Use pnpm."],
            );

            const piRun = conversations.events.find(
              (event) =>
                event.threadId === piThread.id &&
                event.type === "run-status" &&
                event.status === "running",
            )!.runId;

            assert.deepEqual(
              conversations.events.flatMap((event) =>
                event.runId === piRun && event.type === "message-start" ? [event.role] : [],
              ),
              ["user", "assistant", "user"],
            );

            assert.deepEqual(conversations.userPrompts(piThread.id), [piHeld, "Use pnpm."]);
            await manager.cancel(piThread.id);
            assert.deepEqual(conversations.outcomes(piThread.id), ["cancelled"]);

            const codexThread = await namedThreadWithFinishedRun("codex", codexAccountId);

            assert.equal(
              await manager.send(message(codexThread, "Install the dependencies.")),
              "started",
            );

            await assistantStarted(codexThread.id, 0);
            assert.equal(await manager.send(message(codexThread, "Use pnpm.", "steer")), "steered");

            await conversations.until(() => conversations.outcomes(codexThread.id).length === 1);
            assert.deepEqual(conversations.outcomes(codexThread.id), ["completed"]);

            const codexRun = conversations.events
              .filter((event) => event.threadId === codexThread.id && event.type === "run-status")
              .at(-1)!.runId;

            const transcript = conversations.events.flatMap((event) => {
              if (event.runId !== codexRun) return [];
              if (event.type === "message-start") return [`start:${event.role}`];

              return event.type === "message-delta" ? [event.text] : [];
            });

            const steered = transcript.indexOf("Use pnpm.");

            assert.deepEqual(transcript.slice(0, 2), ["start:user", "Install the dependencies."]);
            assert.equal(transcript[steered - 1], "start:user");
            assert.equal(transcript[steered + 1], "start:assistant");
            assert.equal(transcript.slice(steered + 2).join(""), "Steered: Use pnpm.");

            assert.deepEqual(conversations.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Queued prompts ran in order, paused on stop, and steered prompts reached Pi and Codex.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
