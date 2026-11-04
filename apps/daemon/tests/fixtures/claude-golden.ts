import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ApprovalMode, ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { ThreadManager } from "../../src/threads";
import { deltaCoalescing } from "../../src/threads/EventProjector";
import {
  assistant,
  progress,
  startMessage,
  stream,
  text,
  thinking,
  toolInput,
  toolResult,
  toolStart,
  type ControlledScenario,
  type WireInput,
  type WireMessage,
} from "../controlled-claude";

const execute = promisify(execFile);
const executable = process.argv[2]!;

type Approval = Extract<ThreadEvent, { type: "approval-requested" }>;

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

function canUseTool(
  callId: string,
  toolName: string,
  input: WireInput,
  chefRule = true,
): WireMessage {
  return {
    type: "control_request",
    request_id: `permission-${callId}`,
    request: {
      subtype: "can_use_tool",
      tool_name: toolName,
      tool_use_id: callId,
      input,
      permission_suggestions: [],
      matched_ask_rule: chefRule ? { source: "flagSettings", tool_name: toolName } : undefined,
    },
  };
}

function mcp(id: number, message: WireInput): WireMessage {
  return {
    type: "control_request",
    request_id: `mcp-${id}`,
    request: { subtype: "mcp_message", server_name: "chef", message },
  };
}

const blockStop = (index: number) => stream({ type: "content_block_stop", index });

const question = {
  question: "Which shelf should hold the flour?",
  header: "Shelf",
  options: [
    { label: "Top", description: "The top shelf" },
    { label: "Bottom", description: "The bottom shelf" },
  ],
  multiSelect: false,
};

class Threads {
  readonly events: ThreadEvent[] = [];
  readonly failures: unknown[] = [];
  readonly manager: ThreadManager;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string) {
    this.manager = new ThreadManager(
      database,
      dataDirectory,
      new AgentAccountManager(database, dataDirectory),
      {
        publish: (event) => {
          this.events.push(event);

          for (const wake of this.waiting.splice(0)) wake();
        },
        snapshotChanged: async () => undefined,
        reportError: (cause) => this.failures.push(cause),
      },
      // SAFETY: the production size with a window that never elapses here, so wire timing cannot split a coalesced delta; TestClock tests cover the window.
      { window: "1 hour", size: deltaCoalescing.size },
    );
  }

  async next<T extends ThreadEvent>(match: (event: ThreadEvent) => event is T): Promise<T> {
    for (;;) {
      const found = this.events.find(match);

      if (found) return found;
      assert.deepEqual(this.failures, []);
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  approval(callId: string) {
    return this.next(
      (event): event is Approval => event.type === "approval-requested" && event.callId === callId,
    );
  }

  async answer(
    missionId: string,
    callId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
  ) {
    const approval = await this.approval(callId);

    await this.manager.respond(missionId, approval.approvalId, decision, answers);
  }

  lastRunId(missionId: string) {
    const start = this.events.findLast(
      (event) =>
        event.missionId === missionId && event.type === "message-start" && event.role === "user",
    );

    assert.ok(start, "Expected the user message of the reserved run.");

    return start.runId;
  }

  finished(runId: string) {
    return this.next(
      (event): event is RunStatus =>
        event.type === "run-status" && event.runId === runId && terminal.has(event.status),
    );
  }

  async start(
    projectId: string,
    agentAccountId: string,
    approvalMode: ApprovalMode,
    scenario: ControlledScenario,
    planMode = false,
  ) {
    const mission = await this.manager.start({
      type: "start-mission",
      projectId,
      agentAccountId,
      model: null,
      effort: null,
      fastMode: false,
      approvalMode,
      planMode,
      // SAFETY: worktree mode awaits the title before the turn, so their events cannot interleave.
      mode: "worktree",
      prompt: JSON.stringify(scenario),
      context: { mentions: [], attachmentIds: [] },
    });

    return { missionId: mission.id, runId: this.lastRunId(mission.id) };
  }

  async send(missionId: string, approvalMode: ApprovalMode, scenario: ControlledScenario) {
    for (;;) {
      const sent = await this.manager
        .send({
          type: "send-message",
          missionId,
          model: null,
          effort: null,
          fastMode: false,
          approvalMode,
          prompt: JSON.stringify(scenario),
          context: { mentions: [], attachmentIds: [] },
        })
        .then(
          () => true,
          (cause: unknown) => {
            if (stillReleasingPreviousRun(cause)) return false;

            throw cause;
          },
        );

      if (sent) return this.lastRunId(missionId);
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
}

const stillReleasingPreviousRun = (cause: unknown) =>
  cause instanceof Error && cause.message.includes("already has an active run");

interface GoldenScenario {
  name: string;
  mission: { id: string; name?: string; approvalMode?: string; planMode?: boolean };
  session: { sessionId: string; cwd: string | null } | null;
  events: ThreadEvent[];
}

const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const timestampPattern = /"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z"/g;

function normalize(scenario: GoldenScenario, directory: string): GoldenScenario {
  const ids = new Map<string, string>();

  return JSON.parse(
    JSON.stringify(scenario)
      .replace(timestampPattern, '"<timestamp>"')
      .replaceAll(directory, "<tmp>")
      .replace(uuidPattern, (id) => {
        const known = ids.get(id) ?? `<id-${ids.size + 1}>`;
        ids.set(id, known);

        return known;
      }),
  );
}

async function persisted(database: Database, missionId: string) {
  const events: ThreadEvent[] = [];
  let cursor = 0;

  for (;;) {
    const replay = await database.threadReplay(missionId, cursor);
    events.push(...replay.events);

    if (replay.cursor >= replay.watermark || replay.events.length === 0) return events;
    cursor = replay.cursor;
  }
}

const usage = {
  total_cost_usd: 0.0125,
  duration_ms: 1500,
  duration_api_ms: 1200,
  num_turns: 2,
  modelUsage: {
    "controlled-model": {
      inputTokens: 120,
      outputTokens: 45,
      cacheReadInputTokens: 30,
      cacheCreationInputTokens: 5,
      webSearchRequests: 0,
      costUSD: 0.0125,
      contextWindow: 200000,
      maxOutputTokens: 32000,
    },
  },
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-claude-golden-")))),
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

        const scenarios = await runPromise(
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

            const threads = new Threads(database, dataDirectory);
            const missions: Array<{ name: string; missionId: string }> = [];
            const settle = async (runId: string, status: string) =>
              assert.equal((await threads.finished(runId)).status, status);

            const streamed = await threads.start(projectId, agentAccountId, "ask", {
              steps: [
                startMessage("msg-streamed"),
                thinking("Weighing the pantry layout."),
                text("Checking "),
                text("the pantry."),
                toolStart("tool-bash", "Bash", 0),
                toolInput('{"command":"ls', 0),
                toolInput(' -la"}', 0),
                blockStop(0),
                toolStart("tool-read", "Read", 1),
                toolInput('{"file_path":"/workspace/pantry.md"}', 1),
                blockStop(1),
                assistant("msg-streamed", [
                  { type: "thinking", thinking: "Weighing the pantry layout.", signature: "sig" },
                  { type: "text", text: "Checking the pantry." },
                  { type: "tool_use", id: "tool-bash", name: "Bash", input: { command: "ls -la" } },
                  {
                    type: "tool_use",
                    id: "tool-read",
                    name: "Read",
                    input: { file_path: "/workspace/pantry.md" },
                  },
                ]),
                toolResult("tool-bash"),
                toolResult("tool-read", true),
                progress("tool-grep", "Grep"),
                thinking("A subagent thought Chef ignores.", "tool-bash"),
                toolStart("subagent-tool", "Bash", 0, "tool-bash"),
                toolResult("tool-grep"),
                assistant("msg-final", [
                  { type: "thinking", thinking: "Unstreamed reasoning.", signature: "sig" },
                  { type: "text", text: "The flour is on the top shelf." },
                ]),
              ],
              result: usage,
            });

            missions.push({
              name: "streamed text, thinking, tool lifecycle and usage",
              ...streamed,
            });

            await settle(streamed.runId, "completed");

            await settle(
              await threads.send(streamed.missionId, "ask", {
                steps: [text("Resumed in the same session.")],
              }),
              "completed",
            );

            const allowed = await threads.start(projectId, agentAccountId, "ask", {
              decision: "allow",
              steps: [
                canUseTool("ask-bash", "Bash", {
                  command: "npm test",
                  description: "Run the tests",
                }),
                canUseTool("ask-question", "AskUserQuestion", { questions: [question] }, false),
                text("Tests pass and the flour goes on top."),
              ],
            });

            missions.push({ name: "ask mode approvals allowed", ...allowed });
            await threads.answer(allowed.missionId, "ask-bash", "allow");
            await threads.answer(allowed.missionId, "ask-question", "allow", {
              [question.question]: "Top",
            });

            await settle(allowed.runId, "completed");

            const denied = await threads.start(projectId, agentAccountId, "ask", {
              decision: "deny",
              steps: [
                canUseTool("ask-write", "Write", {
                  file_path: path.join(checkout, "notes.md"),
                  content: "Pantry notes",
                }),
                text("Understood, I left the notes alone."),
              ],
            });

            missions.push({ name: "ask mode approval denied", ...denied });
            await threads.answer(denied.missionId, "ask-write", "deny");
            await settle(denied.runId, "completed");

            const auto = await threads.start(projectId, agentAccountId, "auto", {
              decision: "allow",
              steps: [
                canUseTool("auto-bash", "Bash", {
                  command: "rm -rf build && npm test",
                  description: "Rebuild",
                }),
                canUseTool("auto-question", "AskUserQuestion", { questions: [question] }, false),
                text("Rebuilt without asking; the question still asked."),
              ],
            });

            missions.push({ name: "auto mode", ...auto });
            await threads.answer(auto.missionId, "auto-question", "allow", {
              [question.question]: "Bottom",
            });

            await settle(auto.runId, "completed");

            const plan = await threads.start(
              projectId,
              agentAccountId,
              "ask",
              {
                decision: "allow",
                steps: [
                  canUseTool(
                    "plan-exit",
                    "ExitPlanMode",
                    { plan: "1. Sort the shelves.\n2. Label the jars." },
                    false,
                  ),
                  text("Plan approved; sorting now."),
                ],
              },
              true,
            );

            missions.push({ name: "plan mode approval", ...plan });
            await threads.answer(plan.missionId, "plan-exit", "allow");
            await settle(plan.runId, "completed");

            const failed = await threads.start(projectId, agentAccountId, "ask", {
              steps: [text("Starting the inventory.")],
              result: {
                ...usage,
                subtype: "error_during_execution",
                is_error: true,
                errors: ["Controlled CLI lost the inventory."],
              },
            });

            missions.push({ name: "failed run", ...failed });
            await settle(failed.runId, "failed");

            const child: ControlledScenario = {
              steps: [
                startMessage("msg-child"),
                toolStart("child-read", "Read", 0),
                toolInput('{"file_path":"/workspace/child.md"}', 0),
                blockStop(0),
                toolResult("child-read"),
                text("The child read the label."),
              ],
            };

            const delegated = await threads.start(projectId, agentAccountId, "ask", {
              decision: "allow",
              steps: [
                canUseTool(
                  "delegate-call",
                  "mcp__chef__delegate",
                  { mission: JSON.stringify(child), tools: ["Read"] },
                  false,
                ),
                mcp(0, {
                  jsonrpc: "2.0",
                  id: 0,
                  method: "initialize",
                  params: {
                    protocolVersion: "2025-06-18",
                    capabilities: {},
                    clientInfo: { name: "controlled-cli", version: "1.0.0" },
                  },
                }),
                mcp(1, {
                  jsonrpc: "2.0",
                  id: 1,
                  method: "tools/call",
                  params: {
                    name: "delegate",
                    arguments: { mission: JSON.stringify(child), tools: ["Read"] },
                  },
                }),
                text("The child reported back."),
              ],
            });

            missions.push({ name: "delegated child run", ...delegated });
            await threads.answer(delegated.missionId, "delegate-call", "allow");
            await settle(delegated.runId, "completed");

            const cancelled = await threads.start(projectId, agentAccountId, "ask", {
              decision: "deny",
              holdOpen: true,
              steps: [
                canUseTool("cancel-bash", "Bash", { command: "npm run bake", description: "Bake" }),
              ],
            });

            missions.push({ name: "run cancelled while awaiting approval", ...cancelled });
            await threads.approval("cancel-bash");
            await threads.manager.cancel(cancelled.missionId);
            await settle(cancelled.runId, "cancelled");

            assert.deepEqual(threads.failures, []);
            await threads.manager.close();

            const snapshot = await database.snapshot();

            return Promise.all(
              missions.map(async ({ name, missionId }) => {
                const events = await persisted(database, missionId);

                assert.deepEqual(
                  JSON.parse(
                    JSON.stringify(threads.events.filter((event) => event.missionId === missionId)),
                  ),
                  events,
                  "Chef publishes exactly the persisted events, in order, as clients receive them.",
                );

                const mission = snapshot.missions.find((item) => item.id === missionId);

                return normalize(
                  {
                    name,
                    mission: {
                      id: missionId,
                      name: mission?.name,
                      approvalMode: mission?.approvalMode,
                      planMode: mission?.planMode,
                    },
                    session: await database.threadSession(missionId),
                    events,
                  },
                  directory,
                );
              }),
            );
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(JSON.stringify(scenarios));
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
