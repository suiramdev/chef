import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { delimiter } from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ConversationEvent } from "@chef/domain";
import { Effect, Schema } from "effect";

import { AgentAccountManager, snapshotAgentAccount } from "../../src/agent-accounts";
import { ConversationManager } from "../../src/conversations";
import { ompDriver } from "../../src/engines/acp/AcpDriver";
import { EngineOptionUnsupported } from "../../src/engines/EngineOptions";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";

const execute = promisify(execFile);
const fakeAgent = process.argv[2]!;

const decodeLogEntry = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ method: Schema.optional(Schema.String) })),
);

type RunStatus = Extract<ConversationEvent, { type: "run-status" }>;

const terminal = ["completed", "failed", "cancelled", "interrupted"];

class Conversations {
  readonly events: ConversationEvent[] = [];
  readonly errors: unknown[] = [];
  readonly manager: ConversationManager;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string, accounts: AgentAccountManager) {
    this.manager = new ConversationManager(database, dataDirectory, accounts, {
      publish: (event) => {
        this.events.push(event);

        for (const wake of this.waiting.splice(0)) wake();
      },
      snapshotChanged: async () => undefined,
      reportError: (cause) => this.errors.push(cause),
    });
  }

  async finished(threadId: string, runs: number): Promise<RunStatus> {
    for (;;) {
      const ended = this.events.filter(
        (event): event is RunStatus =>
          event.type === "run-status" &&
          event.threadId === threadId &&
          terminal.includes(event.status),
      );

      if (ended.length >= runs) return ended[runs - 1]!;
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  replies(threadId: string): string[] {
    const assistant = new Set(
      this.events.flatMap((event) =>
        event.type === "message-start" && event.threadId === threadId && event.role === "assistant"
          ? [event.messageId]
          : [],
      ),
    );

    return this.events.flatMap((event) =>
      event.type === "message-delta" && assistant.has(event.messageId) ? [event.text] : [],
    );
  }
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-acp-accounts-")))),
    (directory) =>
      attempt(async () => {
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|GIT_)/i.test(key)) delete process.env[key];

        const bin = path.join(directory, "bin");
        await mkdir(bin);
        const omp = path.join(bin, "omp");
        await copyFile(fakeAgent, omp);
        await chmod(omp, 0o700);
        const log = path.join(directory, "agent.jsonl");

        Object.assign(process.env, {
          HOME: directory,
          PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(delimiter),
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
          CHEF_TEST_ACP_LOG: log,
          CHEF_TEST_ACP_FLAGS: "--load-session --models-config",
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
            const accounts = new AgentAccountManager(database, dataDirectory);
            const projectId = await database.createProject("Pantry", [repository]);
            const before = (await database.snapshot()).agentAccounts;

            assert.deepEqual(
              before.map((account) => account.harnessId),
              ["claude", "codex"],
            );

            const id = await accounts.create("omp", "  OMP  ");
            const account = (await database.snapshot()).agentAccounts.find(
              (item) => item.id === id,
            );

            assert.deepEqual(account, {
              id,
              harnessId: "omp",
              name: "OMP",
              enabled: true,
              configDirectory: null,
            });

            assert.deepEqual(snapshotAgentAccount(account).capabilities, ompDriver.capabilities);
            await assert.rejects(accounts.create("omp", "Second OMP"), /already added/);
            await assert.rejects(accounts.create("amp", "Amp"), /additional accounts/);
            assert.equal(
              await database.createAgentAccount({ ...account, id: crypto.randomUUID() }),
              false,
            );

            const status = await accounts.status(id);

            assert.equal(status.available, true, status.message ?? undefined);
            assert.equal(status.authentication, "ready");
            assert.equal(status.version, "fake-acp 1.0.0");
            assert.equal(status.message, "Sign-in managed by OMP.");

            const models = await accounts.models(id, new AbortController().signal);

            assert.deepEqual(
              {
                status: models.status,
                models: models.models.map((model) => model.id),
                defaultModel: models.defaultModel,
              },
              {
                status: "available",
                models: ["fake/alpha", "fake/beta"],
                defaultModel: "fake/alpha",
              },
            );

            assert.equal(
              (await accounts.usage(id, new AbortController().signal)).status,
              "not-applicable",
            );

            await assert.rejects(accounts.loginTarget(account), /available for OMP/);
            assert.equal((await accounts.resolve(id)).executable, await realpath(omp));

            const conversations = new Conversations(database, dataDirectory, accounts);
            const request = {
              projectId,
              agentAccountId: id,
              model: null,
              effort: null,
              fastMode: false,
              approvalMode: "ask",
              mode: "checkout",
              context: { mentions: [], attachmentIds: [] },
            } as const;

            await assert.rejects(
              conversations.manager.start({
                ...request,
                type: "start-conversation",
                planMode: true,
                prompt: "Plan the pantry",
              }),
              EngineOptionUnsupported,
            );

            await assert.rejects(
              conversations.manager.start({
                ...request,
                type: "start-conversation",
                effort: "high",
                prompt: "Stock the pantry",
              }),
              EngineOptionUnsupported,
            );

            const thread = await conversations.manager.start({
              ...request,
              type: "start-conversation",
              model: "fake/beta",
              prompt: "Stock the pantry",
            });

            const first = await conversations.finished(thread.id, 1);

            assert.equal(first.status, "completed", first.message ?? undefined);
            assert.deepEqual(conversations.replies(thread.id), ["fake-acp reply"]);
            assert.deepEqual(await database.conversationSession(thread.id), {
              sessionId: "fake-session-1",
              cwd: repository.repositoryPath,
              resumeAt: null,
            });

            // SAFETY: the run reports completed just before it releases the Thread.
            for (;;) {
              const sent = await conversations.manager
                .send({
                  type: "send-message",
                  threadId: thread.id,
                  prompt: "And the spices",
                  model: "fake/beta",
                  effort: null,
                  fastMode: false,
                  approvalMode: "ask",
                  context: { mentions: [], attachmentIds: [] },
                })
                .then(
                  () => true,
                  (cause: unknown) => {
                    if (String(cause).includes("already has an active run")) return false;

                    throw cause;
                  },
                );

              if (sent) break;
              await new Promise((resolve) => setImmediate(resolve));
            }

            const second = await conversations.finished(thread.id, 2);

            assert.equal(second.status, "completed", second.message ?? undefined);
            assert.deepEqual(conversations.replies(thread.id), [
              "fake-acp reply",
              "fake-acp reply",
            ]);

            const methods = (await readFile(log, "utf8"))
              .trim()
              .split("\n")
              .map((line) => decodeLogEntry(line).method)
              .filter((method) => method?.startsWith("session/"));

            assert.deepEqual(methods.slice(-6), [
              "session/new",
              "session/set_config_option",
              "session/prompt",
              "session/load",
              "session/set_config_option",
              "session/prompt",
            ]);

            for (const error of conversations.errors)
              assert.match(String(error), /one-shot structured generations/);

            console.log(
              "OMP account added once, ready status from its session, model catalog, no quota or sign-in, ACP run on a chosen model and session/load resume passed.",
            );
          }).pipe(Effect.ensuring(Effect.promise(() => database.close()))),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
