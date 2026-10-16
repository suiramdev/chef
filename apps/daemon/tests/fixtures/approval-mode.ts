import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ApprovalMode, ConversationEvent } from "@chef/domain";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { ConversationManager } from "../../src/conversations";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import type { ControlledScenario, WireInput, WireMessage } from "../controlled-claude";

const execute = promisify(execFile);
const executable = process.argv[2]!;

function request(callId: string, toolName: string, input: WireInput): WireMessage {
  return {
    type: "control_request",
    request_id: randomUUID(),
    request: {
      subtype: "can_use_tool",
      tool_name: toolName,
      tool_use_id: callId,
      input,
      permission_suggestions: [],
      matched_ask_rule: { source: "flagSettings", tool_name: toolName },
    },
  };
}

const question = "Which shelf should hold the flour?";

const answeredCallIds: Readonly<Record<string, true>> = { "auto-question": true, "ask-bash": true };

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

          if (event.type === "approval-requested" && !answeredCallIds[event.callId ?? ""]) {
            this.failures.push(new Error(`Unexpected approval request for ${event.callId}`));
            void this.manager
              .respond(event.threadId, event.approvalId, "deny")
              .catch((cause: unknown) => this.failures.push(cause));
          }

          for (const wake of this.waiting.splice(0)) wake();
        },
        snapshotChanged: async () => undefined,
        reportError: (cause) => this.failures.push(cause),
      },
    );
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

  approval(callId: string) {
    return this.next(
      (event): event is Extract<ConversationEvent, { type: "approval-requested" }> =>
        event.type === "approval-requested" && event.callId === callId,
    );
  }

  async finished(runId: string) {
    const status = await this.next(
      (event): event is Extract<ConversationEvent, { type: "run-status" }> =>
        event.type === "run-status" &&
        event.runId === runId &&
        ["completed", "failed", "cancelled", "interrupted"].includes(event.status),
    );

    assert.deepEqual(this.failures, []);
    assert.equal(status.status, "completed", status.message ?? undefined);
  }

  requestedCallIds(threadId: string) {
    return this.events.flatMap((event) =>
      event.type === "approval-requested" && event.threadId === threadId ? [event.callId] : [],
    );
  }
}

async function start(
  conversations: Conversations,
  projectId: string,
  agentAccountId: string,
  approvalMode: ApprovalMode,
  scenario: ControlledScenario,
) {
  const thread = await conversations.manager.start({
    type: "start-conversation",
    projectId,
    agentAccountId,
    model: null,
    effort: null,
    fastMode: false,
    approvalMode,
    mode: "checkout",
    prompt: JSON.stringify(scenario),
    context: { mentions: [], attachmentIds: [] },
  });

  assert.equal(thread.approvalMode, approvalMode);

  return thread.id;
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-approval-mode-")))),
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
        const workspace = repository.repositoryPath;
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const agentAccountId = (await database.snapshot()).agentAccounts.find(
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

            const conversations = new Conversations(database, dataDirectory);

            const auto = await start(conversations, projectId, agentAccountId, "auto", {
              decision: "allow",
              steps: [
                request("auto-bash", "Bash", {
                  command: "rm -rf build && npm test",
                  description: "Controlled command",
                }),
                request("auto-write", "Write", {
                  file_path: path.join(workspace, "notes.md"),
                  content: "Pantry notes",
                }),
                request("auto-question", "AskUserQuestion", {
                  questions: [
                    {
                      question,
                      header: "Shelf",
                      options: [
                        { label: "Top", description: "The top shelf" },
                        { label: "Bottom", description: "The bottom shelf" },
                      ],
                      multiSelect: false,
                    },
                  ],
                }),
              ],
            });

            const asked = await conversations.approval("auto-question");
            assert.deepEqual(
              asked.questions?.map((item) => item.question),
              [question],
            );

            await conversations.manager.respond(auto, asked.approvalId, "allow", {
              [question]: "Top",
            });

            await conversations.finished(asked.runId);
            assert.deepEqual(conversations.requestedCallIds(auto), ["auto-question"]);
            assert.equal(
              (await database.snapshot()).threads.find((thread) => thread.id === auto)
                ?.approvalMode,
              "auto",
            );

            const ask = await start(conversations, projectId, agentAccountId, "ask", {
              decision: "allow",
              steps: [
                request("ask-bash", "Bash", {
                  command: "rm -rf build && npm test",
                  description: "Controlled command",
                }),
              ],
            });

            const bashApproval = await conversations.approval("ask-bash");
            assert.ok(
              conversations.events.some(
                (event) =>
                  event.type === "run-status" &&
                  event.runId === bashApproval.runId &&
                  event.status === "awaiting-approval",
              ),
            );

            await conversations.manager.respond(ask, bashApproval.approvalId, "allow");

            await conversations.finished(bashApproval.runId);
            assert.deepEqual(conversations.requestedCallIds(ask), ["ask-bash"]);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Auto mode allowed actions without approval; ask mode and questions still asked.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
