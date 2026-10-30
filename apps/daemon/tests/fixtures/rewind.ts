import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase } from "@chef/database";
import {
  defaultThreadLayout,
  withoutRewoundRuns,
  type ConversationEvent,
  type Thread,
} from "@chef/domain";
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
import { assistant, startMessage, text, type ControlledScenario } from "../controlled-claude";

const execute = promisify(execFile);
const executable = process.argv[2]!;
const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-rewind-")))),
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
        await execute("git", ["-C", checkout, "init", "--initial-branch=main"]);
        await execute("git", [
          "-C",
          checkout,
          "-c",
          "user.name=Chef",
          "-c",
          "user.email=chef@example.invalid",
          "commit",
          "--allow-empty",
          "-m",
          "Initial",
        ]);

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

            const events: ConversationEvent[] = [];
            const failures: unknown[] = [];
            let wake = () => {};
            const runs = new RunService({
              database,
              dataDirectory,
              callbacks: {
                publish: (event) => {
                  events.push(event);
                  wake();
                },
                snapshotChanged: async () => undefined,
                reportError: (cause) => failures.push(cause),
              },
              generate: makeGenerate(database),
              attachments: new AttachmentService(database, dataDirectory),
              prompts: new PromptAssembler(database, dataDirectory),
              runTurn: runEngineTurn,
            });

            const threadId = randomUUID();
            const created: Thread = {
              id: threadId,
              projectId,
              name: "Rewind",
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
            };

            const turn = async (reply: string, create = false) => {
              const scenario: ControlledScenario = {
                steps: [
                  startMessage(`msg-${reply}`),
                  text(reply),
                  assistant(`msg-${reply}`, [{ type: "text", text: reply }]),
                ],
              };

              const thread = create
                ? created
                : (await database.snapshot()).threads.find((item) => item.id === threadId)!;

              const before = events.length;
              await runs.reserve(
                thread,
                project,
                agent,
                JSON.stringify(scenario),
                { mentions: [], attachmentIds: [] },
                create,
                new Map(),
              );

              for (;;) {
                const status = events
                  .slice(before)
                  .find((event) => event.type === "run-status" && terminal.has(event.status));

                if (status?.type === "run-status") {
                  assert.equal(status.status, "completed", status.message ?? undefined);

                  // SAFETY: the run releases its Thread just after its final status is published.
                  while (!(await runs.claim(threadId, async () => true).catch(() => false)))
                    await new Promise((resolve) => setImmediate(resolve));

                  return status.runId;
                }

                assert.deepEqual(failures, []);
                await new Promise<void>((resolve) => (wake = resolve));
              }
            };

            const messages = async () => {
              const { events: stored } = await database.conversationReplay(threadId, 0);

              return withoutRewoundRuns(stored).flatMap((event) =>
                event.type === "message-delta" ? [event.text.split("\n").at(-1)] : [],
              );
            };

            const startOf = async (runId: string, role: "user" | "assistant") => {
              const { events: stored } = await database.conversationReplay(threadId, 0);
              const start = stored.find(
                (event) =>
                  event.type === "message-start" && event.runId === runId && event.role === role,
              );

              assert.ok(start?.type === "message-start");

              return start.messageId;
            };

            const first = await turn("one", true);
            const second = await turn("two");
            const third = await turn("three");

            const original = await database.conversationSession(threadId);
            assert.ok(original);
            assert.equal(original.resumeAt, null);

            await runs.rewind(threadId, await startOf(second, "assistant"));

            await assert.rejects(
              runs.rewind(threadId, await startOf(third, "assistant")),
              (cause: unknown) =>
                cause instanceof ConversationError &&
                cause.message === "This message is no longer part of the conversation.",
            );

            const kept = await database.conversationSession(threadId);
            assert.equal(kept?.sessionId, original.sessionId);
            assert.ok(kept?.resumeAt, "rewinding keeps the session at the kept run's checkpoint");
            assert.equal((await messages()).length, 4);

            const forked = await turn("four");
            const resumed = await database.conversationSession(threadId);
            assert.notEqual(resumed?.sessionId, original.sessionId, "the CLI forked the session");
            assert.equal(resumed?.resumeAt, null);
            assert.equal((await messages()).length, 6);

            await assert.rejects(
              runs.rewind(threadId, await startOf(forked, "assistant")),
              (cause: unknown) =>
                cause instanceof ConversationError &&
                cause.message === "Nothing follows this message to rewind.",
            );

            await runs.rewind(threadId, await startOf(first, "user"));
            assert.equal(await database.conversationSession(threadId), null);
            assert.deepEqual(await messages(), []);

            const rewound = events.filter((event) => event.type === "conversation-rewound");
            assert.equal(rewound.length, 2);
            assert.deepEqual(failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write("Rewind truncated the conversation and forked the harness session.\n");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
