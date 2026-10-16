import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ConversationEvent } from "@chef/domain";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { ConversationError, ConversationManager } from "../../src/conversations";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import type { ControlledScenario, WireInput, WireMessage } from "../controlled-claude";

const execute = promisify(execFile);
const executable = process.argv[2]!;

type AskRule = { source: string; tool_name: string; rule_content?: string };

function request(
  callId: string,
  toolName: string,
  input: WireInput,
  matchedAskRule: AskRule = { source: "flagSettings", tool_name: toolName },
): WireMessage {
  return {
    type: "control_request",
    request_id: randomUUID(),
    request: {
      subtype: "can_use_tool",
      tool_name: toolName,
      tool_use_id: callId,
      input,
      permission_suggestions: [],
      matched_ask_rule: matchedAskRule,
    },
  };
}

const bash = (callId: string, command: string, matchedAskRule?: AskRule) =>
  request(callId, "Bash", { command, description: "Controlled command" }, matchedAskRule);

const answeredCallIds: ReadonlySet<string> = new Set([
  "log-remembered",
  "log-piped",
  "log-chained",
  "log-outside",
  "status",
  "log-user-ask",
  "edit-remembered",
  "edit-hook",
  "edit-outside",
  "status-again",
  "npm-first",
  "npm-second",
]);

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

          if (event.type === "approval-requested" && !answeredCallIds.has(event.callId ?? "")) {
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

  requestedCallIds(runId: string) {
    return this.events.flatMap((event) =>
      event.type === "approval-requested" && event.runId === runId ? [event.callId] : [],
    );
  }
}

async function start(
  conversations: Conversations,
  projectId: string,
  agentAccountId: string,
  scenario: ControlledScenario,
) {
  const thread = await conversations.manager.start({
    type: "start-conversation",
    projectId,
    agentAccountId,
    model: null,
    effort: null,
    fastMode: false,
    approvalMode: "ask",
    mode: "checkout",
    prompt: JSON.stringify(scenario),
    context: { mentions: [], attachmentIds: [] },
  });

  return thread.id;
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-approval-rules-")))),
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
        const filename = path.join(directory, "chef.sqlite");
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        let database = await openDatabase(filename);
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

        await runPromise(
          attempt(async () => {
            let conversations = new Conversations(database, dataDirectory);
            const first = await start(conversations, projectId, agentAccountId, {
              decision: "allow",
              steps: [
                bash("log-remembered", "git log --oneline"),
                bash("log-variant", "git log -n 1 --format=%H"),
                bash("log-piped", "git log --oneline | cat"),
                bash("log-chained", "git log && rm -rf src"),
                bash("log-outside", "git log --output=/tmp/chef-log"),
                bash("status", "git status"),
                bash("log-user-ask", "git log --stat", {
                  source: "userSettings",
                  tool_name: "Bash",
                  rule_content: "git log:*",
                }),
                request("edit-remembered", "Edit", {
                  file_path: path.join(workspace, "src", "stock.ts"),
                  old_string: "a",
                  new_string: "b",
                }),
                request("write-covered", "Write", {
                  file_path: path.join(workspace, "notes.md"),
                  content: "Pantry notes",
                }),
                request("edit-hook", "Edit", {
                  file_path: path.join(workspace, ".git", "hooks", "pre-commit"),
                  old_string: "a",
                  new_string: "b",
                }),
                request("edit-outside", "Write", {
                  file_path: path.join(directory, "elsewhere.txt"),
                  content: "Outside the workspace",
                }),
              ],
            });

            const log = await conversations.approval("log-remembered");
            assert.deepEqual(log.alwaysAllow, { label: "`git log` commands in pantry" });

            await assert.rejects(
              conversations.manager.respond(first, log.approvalId, "deny", undefined, "always"),
              (error) =>
                error instanceof ConversationError &&
                error.message === "Only an allowed request can be remembered.",
            );

            await conversations.manager.respond(
              first,
              log.approvalId,
              "allow",
              undefined,
              "always",
            );

            for (const callId of ["log-piped", "log-chained", "log-outside"]) {
              const unsafe = await conversations.approval(callId);
              assert.equal(unsafe.alwaysAllow, undefined, callId);

              await assert.rejects(
                conversations.manager.respond(
                  first,
                  unsafe.approvalId,
                  "allow",
                  undefined,
                  "always",
                ),
                (error) =>
                  error instanceof ConversationError &&
                  error.message === "Chef can't remember this request. Allow it once instead.",
              );

              await conversations.manager.respond(first, unsafe.approvalId, "allow");
            }

            const status = await conversations.approval("status");
            assert.deepEqual(status.alwaysAllow, { label: "`git status` commands in pantry" });
            await conversations.manager.respond(first, status.approvalId, "allow");

            const userAsk = await conversations.approval("log-user-ask");
            assert.equal(userAsk.alwaysAllow, undefined);
            await conversations.manager.respond(first, userAsk.approvalId, "allow");

            const edit = await conversations.approval("edit-remembered");
            assert.deepEqual(edit.alwaysAllow, { label: "File edits in pantry" });
            await conversations.manager.respond(
              first,
              edit.approvalId,
              "allow",
              undefined,
              "always",
            );

            for (const callId of ["edit-hook", "edit-outside"]) {
              const unsafe = await conversations.approval(callId);
              assert.equal(unsafe.alwaysAllow, undefined, callId);
              await conversations.manager.respond(first, unsafe.approvalId, "allow");
            }

            await conversations.finished(log.runId);
            assert.deepEqual(conversations.requestedCallIds(log.runId), [
              "log-remembered",
              "log-piped",
              "log-chained",
              "log-outside",
              "status",
              "log-user-ask",
              "edit-remembered",
              "edit-hook",
              "edit-outside",
            ]);

            await start(conversations, projectId, agentAccountId, {
              decision: "allow",
              concurrent: true,
              steps: [bash("npm-first", "npm test"), bash("npm-second", "npm test -- --watch")],
            });

            const [npm, covered] = await Promise.all([
              conversations.approval("npm-first"),
              conversations.approval("npm-second"),
            ]);

            await conversations.manager.respond(
              npm.threadId,
              npm.approvalId,
              "allow",
              undefined,
              "always",
            );

            await conversations.finished(npm.runId);
            assert.ok(
              conversations.events.some(
                (event) =>
                  event.type === "approval-resolved" &&
                  event.approvalId === covered.approvalId &&
                  event.decision === "allow",
              ),
            );

            await database.close();
            database = await openDatabase(filename);
            conversations = new Conversations(database, dataDirectory);

            await start(conversations, projectId, agentAccountId, {
              decision: "allow",
              steps: [
                bash("log-after-restart", "git log --oneline -n 3"),
                bash("status-again", "git status"),
                request("write-after-restart", "Write", {
                  file_path: path.join(workspace, "src", "shelf.ts"),
                  content: "export {};",
                }),
                bash("npm-after-restart", "npm test"),
              ],
            });

            const again = await conversations.approval("status-again");
            assert.deepEqual(again.alwaysAllow, { label: "`git status` commands in pantry" });
            await conversations.manager.respond(again.threadId, again.approvalId, "allow");

            await conversations.finished(again.runId);
            assert.deepEqual(conversations.requestedCallIds(again.runId), ["status-again"]);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write("Remembered approvals persisted across runs, threads and restart.\n");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
