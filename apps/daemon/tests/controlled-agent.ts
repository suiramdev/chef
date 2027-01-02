import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import type { Database } from "@chef/database";
import type { ApprovalMode, EffortLevel, ThreadEvent, Mission } from "@chef/domain";

import { AgentAccountManager } from "../src/agents/accounts";
import type { LiveSessions } from "../src/agents/live-sessions";
import { AdapterRuntime, type AdapterRuntimeOptions } from "../src/engines/adapter/runtime";
import { inspectRepository } from "../src/projects/repositories";
import { SecretStore } from "../src/shared/secrets";
import type { Coalescing } from "../src/threads/event-projector";
import type { ReportTiming } from "../src/threads/mission-reports";
import { ThreadManager } from "../src/threads/thread-manager";
import {
  assistantMessage,
  type AssistantMessage,
  contentText,
  type FakeModel,
  type Message,
  type ModelAnswer,
  type ModelStep,
  startFakeAgent,
  toolCall,
  type ToolCall,
} from "./fake-agent/model";

const execute = promisify(execFile);

export const fakeModel = "opencode/m1";

export async function isolate(directory: string): Promise<void> {
  for (const key of Object.keys(process.env))
    if (/^(ANTHROPIC_|OPENAI_|GIT_|CLAUDE|CODEX_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN/i.test(key))
      delete process.env[key];

  const temporary = path.join(directory, "tmp");

  await mkdir(temporary);

  Object.assign(process.env, {
    HOME: directory,
    TMPDIR: temporary,
    GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
  });
}

export async function createPantry(directory: string) {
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

  return inspectRepository(checkout);
}

export const said = (message: Message | undefined): string =>
  message?.role === "user" ? contentText(message.content) : "";

export interface ScriptedAgent {
  script(...steps: ModelStep[]): void;
  readonly unanswered: () => number;
  readonly start: (directory: string) => Promise<Readonly<Record<string, string>>>;
}

const fakeModels: ReadonlyArray<FakeModel> = [
  { id: "m1" },
  { id: "m2", reasoning: true },
  { id: "scout", reasoning: true },
];

export function scriptedAgent(
  chunk = 100_000,
  models: ReadonlyArray<FakeModel> = fakeModels,
  onRequest: (...request: Parameters<ModelAnswer>) => void = () => undefined,
  judge?: (state: string) => string,
): ScriptedAgent {
  const steps: ModelStep[] = [];

  const respond: ModelAnswer = (context, options, state, model) => {
    if (context.messages.some((message) => said(message).includes("CHEF_TITLE_REQUEST")))
      return act(
        toolCall("submit_result", { title: "Pantry run", type: "feat", branch: "pantry-run" }),
      );

    if (judge && context.systemPrompt.includes("The levels are:"))
      return act(toolCall("submit_result", { choice: judge(said(context.messages.at(-1))) }));

    onRequest(context, options, state, model);

    const step = steps.shift();

    if (!step) throw new Error("The agent asked for a response the test never scripted.");

    return step instanceof Function ? step(context, options, state, model) : step;
  };

  return {
    script: (...added) => {
      steps.push(...added);
    },
    unanswered: () => steps.length,
    start: (directory) => startFakeAgent(directory, models, respond, chunk),
  };
}

export const reply = (text: string) => assistantMessage(text);

export const act = (...calls: ToolCall[]) => assistantMessage(calls, { stopReason: "toolUse" });

export const failure = (message: string) =>
  assistantMessage([], { stopReason: "error", errorMessage: message });

export const bash = (id: string, command: string) => toolCall("bash", { command }, { id });

export const write = (id: string, file: string, content: string) =>
  toolCall("write", { path: file, content }, { id });

export const edit = (id: string, file: string, oldText: string, newText: string) =>
  toolCall("edit", { path: file, edits: [{ oldText, newText }] }, { id });

export const read = (id: string, file: string) => toolCall("read", { path: file }, { id });

export function held(): { readonly step: ModelAnswer; readonly reached: Promise<void> } {
  const reached = Promise.withResolvers<void>();

  return {
    reached: reached.promise,
    step: (_context, options) => {
      const signal = options.signal;
      const released = Promise.withResolvers<AssistantMessage>();
      const release = () => released.resolve(reply("Stopped."));

      reached.resolve();

      if (signal.aborted) release();
      else signal.addEventListener("abort", release, { once: true });

      return released.promise;
    },
  };
}

export async function agentAccounts(
  database: Database,
  dataDirectory: string,
  agent: ScriptedAgent,
  plugins?: AdapterRuntimeOptions["plugins"],
) {
  Object.assign(process.env, await agent.start(path.join(dataDirectory, "fake-agent")));

  const runtime = new AdapterRuntime({
    dataDirectory,
    database,
    secrets: new SecretStore({
      directory: dataDirectory,
      backend: "file",
      hasSealedSecrets: () => database.hasSealedSecrets(),
    }),
    threadSettings: () => database.threadSettings(),
    plugins,
  });

  const accounts = new AgentAccountManager(database, dataDirectory, runtime);

  const agentAccountId = (await database.snapshot()).agentAccounts.find(
    (account) => account.harnessId === "chef",
  )?.id;

  assert.ok(agentAccountId, "Every database holds the default account.");
  await accounts.setDefault(agentAccountId, fakeModel, null, false);

  await runtime.account(agentAccountId).discoverModels(AbortSignal.timeout(20_000));

  return { accounts, agentAccountId };
}

type Approval = Extract<ThreadEvent, { type: "approval-requested" }>;

export type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

export const terminal: ReadonlySet<string> = new Set([
  "completed",
  "failed",
  "cancelled",
  "interrupted",
]);

export class Threads {
  readonly events: ThreadEvent[] = [];
  readonly failures: unknown[] = [];
  readonly threadOf = new Map<string, string>();
  readonly manager: ThreadManager;
  snapshots = 0;
  private waiting: Array<() => void> = [];

  constructor(
    private readonly database: Database,
    dataDirectory: string,
    accounts: AgentAccountManager,
    options: {
      readonly answered?: ReadonlySet<string>;
      readonly coalescing?: Coalescing;
      readonly sessions?: LiveSessions;
      readonly reportTiming?: ReportTiming;
    } = {},
  ) {
    this.manager = new ThreadManager(
      database,
      dataDirectory,
      accounts,
      {
        publish: (event, threadId) => {
          this.events.push(event);
          this.threadOf.set(event.runId, threadId);

          if (
            options.answered &&
            event.type === "approval-requested" &&
            !options.answered.has(event.callId ?? "")
          ) {
            this.failures.push(new Error(`Unexpected approval request for ${event.callId}`));
            void this.manager
              .respond(threadId, event.approvalId, "deny")
              .catch((cause: unknown) => this.failures.push(cause));
          }

          this.wake();
        },
        snapshotChanged: async () => {
          this.snapshots += 1;
          this.wake();
        },
        reportError: (cause) => this.failures.push(cause),
      },
      {
        coalescing: options.coalescing,
        sessions: options.sessions,
        reportTiming: options.reportTiming,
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

  async settle(ready: () => Promise<boolean>): Promise<void> {
    for (;;) {
      const woken = new Promise<void>((resolve) => this.waiting.push(resolve));

      if (await ready()) return;
      assert.deepEqual(this.failures, []);
      await woken;
    }
  }

  async next<T extends ThreadEvent>(match: (event: ThreadEvent) => event is T): Promise<T> {
    let found: T | undefined;

    await this.until(() => (found = this.events.find(match)) !== undefined);

    return found!;
  }

  start(
    projectId: string | null,
    agentAccountId: string,
    approvalMode: ApprovalMode,
    prompt: string,
    options: { readonly model?: string; readonly effort?: EffortLevel } = {},
  ) {
    return this.manager.start({
      type: "start-mission",
      projectId,
      agentAccountId,
      model: options.model ?? fakeModel,
      effort: options.effort ?? null,
      approvalMode,
      mode: "checkout",
      prompt,
      context: { mentions: [], attachmentIds: [] },
    });
  }

  approval(callId: string): Promise<Approval> {
    return this.next(
      (event): event is Approval => event.type === "approval-requested" && event.callId === callId,
    );
  }

  ended(missionId: string, after = 0): Promise<RunStatus> {
    return this.next(
      (event): event is RunStatus =>
        event.type === "run-status" &&
        event.missionId === missionId &&
        terminal.has(event.status) &&
        this.events.indexOf(event) >= after,
    );
  }

  async completed(mission: Pick<Mission, "id">): Promise<void> {
    const status = await this.ended(mission.id);

    assert.deepEqual(this.failures, []);
    assert.equal(status.status, "completed", status.message ?? undefined);
  }

  outcomes(missionId: string) {
    return this.events.flatMap((event) =>
      event.type === "run-status" && event.missionId === missionId && terminal.has(event.status)
        ? [event.status]
        : [],
    );
  }

  userPrompts(missionId: string) {
    const starts = new Set(
      this.events.flatMap((event) =>
        event.type === "message-start" && event.role === "user" && event.missionId === missionId
          ? [event.messageId]
          : [],
      ),
    );

    return this.events.flatMap((event) =>
      event.type === "message-delta" && starts.has(event.messageId) ? [event.text] : [],
    );
  }

  requestedCallIds(missionId: string) {
    return this.events.flatMap((event) =>
      event.type === "approval-requested" && event.missionId === missionId ? [event.callId] : [],
    );
  }

  async held(threadId: string): Promise<string[]> {
    return (await this.database.snapshot()).heldMessages.flatMap((item) =>
      item.threadId === threadId ? [item.prompt] : [],
    );
  }
}
