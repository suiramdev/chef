/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import {
  type ApprovalRule,
  type Mission,
  type ToolActivity,
  type ToolOperation,
} from "@chef/domain";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxThinking,
  fauxToolCall,
  getSystemMessageText,
  type AssistantMessage,
  type FauxProviderHandle,
  type FauxResponseStep,
  type Message,
} from "@earendil-works/pi-ai";
import { Cause, Effect, Exit, Option, Schema, Stream } from "effect";

import type { AgentApprovalRequest, AgentManager, AgentRequest } from "../src/agents/request";
import { runAgent } from "../src/agents/run";
import {
  EngineProtocolError,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineEvent,
  type OpenSessionInput,
  type GenerateInput,
} from "../src/engines/engine";
import { EngineOptionUnsupported } from "../src/engines/options";
import type { PiAccountRuntime } from "../src/engines/pi/account-runtime";
import { messagingGuidance } from "../src/engines/pi/chef-tools";
import { piDriver } from "../src/engines/pi/driver";
import { PiRuntime } from "../src/engines/pi/runtime";
import { openPiSession, PiResultMissing, type PiSession } from "../src/engines/pi/session";
import { stallMessage, type StallWindows } from "../src/engines/pi/stream-watchdog";
import { attempt, runPromise } from "../src/shared/errors";
import { withoutGitEnvironment } from "../src/shared/processes";
import { SecretStore } from "../src/shared/secrets";
import { ApprovalBroker, type ApprovalRun } from "../src/threads/approvals/approval-broker";
import type { EventBody } from "../src/threads/event-projector";
import { noProviderAccounts } from "./no-provider-accounts";

interface ModelCall {
  readonly messages: readonly Message[];
  readonly model: string;
  readonly reasoning: string | undefined;
}

interface PiHarness {
  readonly directory: string;
  readonly cwd: string;
  readonly dataDirectory: string;
  readonly sessionDirectory: string;
  readonly faux: FauxProviderHandle;
  readonly pi: PiAccountRuntime;
  readonly calls: ModelCall[];
  readonly input: (overrides?: Partial<OpenSessionInput>) => OpenSessionInput;
}

const withTemporaryDirectory = (prefix: string, use: (directory: string) => Promise<void>) =>
  runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), prefix)))),
      (directory) => attempt(() => use(directory)),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

const withPi = (
  use: (pi: PiHarness) => Promise<void>,
  {
    providers = true,
    stallWindows,
  }: { readonly providers?: boolean; readonly stallWindows?: StallWindows } = {},
) =>
  withTemporaryDirectory("chef-pi-engine-", async (directory) => {
    const cwd = path.join(directory, "workspace");
    const dataDirectory = path.join(directory, "data");

    await mkdir(cwd);
    await mkdir(dataDirectory, { mode: 0o700 });

    // SAFETY: one chunk per block keeps streamed deltas whole, so events compare exactly.
    const faux = fauxProvider({
      provider: "faux",
      models: [
        { id: "m1", name: "Faux One", reasoning: true },
        { id: "m2", name: "Faux Two" },
      ],
      tokenSize: { min: 100_000, max: 100_000 },
    });

    const runtime = new PiRuntime({
      dataDirectory,
      database: noProviderAccounts,
      secrets: new SecretStore({
        directory: dataDirectory,
        backend: "file",
        hasSealedSecrets: async () => false,
      }),
      nativeProviders: providers ? [faux.provider] : [],
      stallWatch: stallWindows && { ...stallWindows, apis: new Set([faux.api]) },
    });

    const pi = runtime.account("5b0d3c1e-8f7a-4e2b-9c6d-1a2b3c4d5e6f");

    await use({
      directory,
      cwd,
      dataDirectory,
      sessionDirectory: path.join(dataDirectory, "pi", "sessions"),
      faux,
      pi,
      calls: [],
      input: (overrides = {}) => ({
        pi,
        environment: process.env,
        workspace: { cwd },
        // SAFETY: always name the faux model, so a provider key in the developer's environment is never picked.
        options: { model: "faux/m1", effort: null },
        resume: Option.none(),
        ...overrides,
      }),
    });
  });

// SAFETY: records what Pi sent the model, so tests read the thread the model actually saw.
const answer =
  (calls: ModelCall[], message: AssistantMessage): FauxResponseStep =>
  (context, options, _state, model) => {
    calls.push({
      messages: structuredClone(context.messages),
      model: `${model.provider}/${model.id}`,
      reasoning: options?.reasoning,
    });

    return message;
  };

function said(message: Message): string | undefined {
  if (message.role !== "user" && message.role !== "assistant") return undefined;
  if (!Array.isArray(message.content)) return message.content;

  let text = "";

  for (const block of message.content) if (block.type === "text") text += block.text;

  return text;
}

const thread = (call: ModelCall | undefined) =>
  (call?.messages ?? []).flatMap((message) => {
    const text = said(message);

    return text === undefined ? [] : [`${message.role}: ${text}`];
  });

const systemText = (call: ModelCall | undefined) =>
  (call?.messages ?? [])
    .flatMap((message) => (message.role === "system" ? [getSystemMessageText(message)] : []))
    .join("\n");

function activeTools(call: ModelCall | undefined): string[] {
  const tools = new Set<string>();

  for (const message of call?.messages ?? []) {
    if (message.role !== "system") continue;

    for (const tool of message.toolsAdded ?? []) tools.add(tool.name);
    for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
  }

  return [...tools].sort();
}

const toolResults = (call: ModelCall | undefined) =>
  (call?.messages ?? []).flatMap((message) =>
    message.role === "toolResult"
      ? [message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("")]
      : [],
  );

type During = (session: PiSession, event: EngineEvent) => Effect.Effect<void, unknown>;

const consume = (session: PiSession, prompt: string, during?: During) =>
  Effect.gen(function* () {
    const events: EngineEvent[] = [];

    yield* session.startTurn({ prompt });

    const exit = yield* session.events.pipe(
      Stream.tap((event) =>
        Effect.andThen(
          Effect.sync(() => events.push(event)),
          during ? during(session, event) : Effect.void,
        ),
      ),
      Stream.runDrain,
      Effect.exit,
    );

    return { events, failure: Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined };
  });

const allow: During = (session, event) =>
  event.type === "approval.requested"
    ? session.respond(event.requestId, Effect.succeed({ decision: "allow" }))
    : Effect.void;

const turn = (input: OpenSessionInput, prompt: string, during?: During) =>
  runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const session = yield* openPiSession(input);
        const result = yield* consume(session, prompt, during);

        return { ...result, resumeToken: yield* session.resumeToken };
      }),
    ),
  );

const opening = (input: OpenSessionInput) =>
  runPromise(Effect.scoped(Effect.flip(openPiSession(input))));

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

const calling = (name: string, input: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage([fauxToolCall(name, input)], { stopReason: "toolUse" });

const piMission = (approvalMode: Mission["approvalMode"]): Mission => ({
  id: randomUUID(),
  projectId: randomUUID(),
  harnessId: "pi",
  agentAccountId: null,
  model: "faux/m1",
  effort: null,
  approvalMode,
  name: "Pantry",
  mode: "checkout",
  workspaces: [],
  lastActivityAt: new Date(0).toISOString(),
  lastReadAt: null,
  archivedAt: null,
  parentMissionId: null,
  ownerBotId: null,
  startedFrom: null,
});

const generation = (pi: PiHarness): GenerateInput => ({
  kind: "title",
  pi: pi.pi,
  environment: process.env,
  workspace: { cwd: pi.cwd },
  options: { model: "faux/m1", effort: null },
  prompt: "Name the basil shelf.",
  systemPrompt: "You name pantry shelves.",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["title"],
    properties: { title: { type: "string", minLength: 1 } },
  },
  tools: [],
  toolDenial: { message: "Naming a shelf can't use tools." },
  progress: () => Effect.void,
});

type Requested = Extract<EventBody, { readonly type: "approval-requested" }>;

interface BrokerRun extends ApprovalRun<BrokerRun> {
  mission: Mission;
  children: Map<string, BrokerRun>;
}

// SAFETY: the real ApprovalBroker decides; only the user's clicks are scripted, answered as each request is shown.
function withBroker(
  pi: PiHarness,
  approvalMode: Mission["approvalMode"],
  decide: (event: Requested) => {
    readonly decision: "allow" | "deny";
    readonly scope?: "once" | "always";
  },
) {
  const rules = new Map<string, ApprovalRule[]>();
  const requested: Requested[] = [];
  const responses: Promise<void>[] = [];
  const run: BrokerRun = {
    id: randomUUID(),
    mission: piMission(approvalMode),
    approvalMode,
    controller: new AbortController(),
    approvals: new Map(),
    children: new Map(),
    ended: false,
  };

  const broker: ApprovalBroker<BrokerRun> = new ApprovalBroker<BrokerRun>({
    database: {
      approvalRules: async (repositoryId) => rules.get(repositoryId) ?? [],
      addApprovalRule: async (repositoryId, rule) => {
        rules.set(repositoryId, [...(rules.get(repositoryId) ?? []), rule]);
      },
    },
    run: (missionId) => (missionId === run.mission.id ? run : undefined),
    lease: () => null,
    mode: async (run) => run.approvalMode,
    emit: async (_run, events) => {
      for (const event of events) {
        if (event.type !== "approval-requested") continue;
        const { decision, scope } = decide(event);

        requested.push(event);
        responses.push(
          broker.respond(run.mission.id, event.approvalId, decision, undefined, scope),
        );
      }
    },
  });

  const onApproval = broker.permission(run, {
    scope: {
      cwd: pi.cwd,
      workspaces: [{ repositoryId: "pantry", repositoryName: "Pantry", workspacePath: pi.cwd }],
    },
    protectedDirectories: [],
  });

  return {
    rules,
    requested,
    responses,
    request: (overrides: Partial<AgentRequest>): AgentRequest => ({
      harnessId: "pi",
      pi: pi.pi,
      environment: process.env,
      model: "faux/m1",
      effort: null,
      approvalMode,
      prompt: "",
      cwd: pi.cwd,
      resume: null,
      signal: run.controller.signal,
      onApproval,
      ...overrides,
    }),
  };
}

const texts = (events: readonly EngineEvent[]) =>
  events.flatMap((event) => (event.type === "message.delta" ? [event.text] : [])).join("");

async function until(ready: () => Promise<boolean>, what: string, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;

  while (!(await ready())) {
    if (Date.now() > deadline)
      throw new Error(`Timed out after ${timeoutMs}ms waiting for ${what}.`);

    // SAFETY: process and file state offer no signal to await; poll the condition against a deadline.
    await Bun.sleep(20);
  }
}

// SAFETY: `ps` lists processes on both Linux and macOS (Linux-only /proc isn't on macOS); a zombie (state Z) has exited, so only live processes match.
async function processesRunning(marker: string): Promise<number[]> {
  const { stdout } = await promisify(execFile)("ps", ["-A", "-o", "pid=,stat=,command="]);

  return stdout.split("\n").flatMap((line) => {
    const [, pid, state, command] = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line) ?? [];

    return pid &&
      !state!.startsWith("Z") &&
      command!.includes(marker) &&
      Number(pid) !== process.pid
      ? [Number(pid)]
      : [];
  });
}

let sleepers = 0;

// SAFETY: the fractional duration makes the sleep's own command line unique to this test.
const sleeper = () => `sleep 60.${process.pid}${++sleepers}`;

// SAFETY: a failing test must not leave its minute-long sleep behind; a pid already gone is fine.
const withSleeper = (use: (marker: string) => Promise<void>) =>
  runPromise(
    Effect.acquireUseRelease(
      Effect.sync(sleeper),
      (marker) => attempt(() => use(marker)),
      (marker) =>
        attempt(async () => {
          for (const pid of await processesRunning(marker)) process.kill(pid, "SIGKILL");
        }).pipe(Effect.ignore),
    ),
  );

const SavedUsage = Schema.Struct({
  input: Schema.Number,
  output: Schema.Number,
  cacheRead: Schema.Number,
  cacheWrite: Schema.Number,
  cost: Schema.Struct({ total: Schema.Number }),
});

type SavedUsage = typeof SavedUsage.Type;

const decodeAssistantEntry = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.Literal("message"),
      message: Schema.Struct({ role: Schema.Literal("assistant"), usage: SavedUsage }),
    }),
  ),
);

// SAFETY: Pi's session file is the record of what each model call cost, independent of the stats Chef reports.
const savedUsage = async (file: string): Promise<SavedUsage[]> =>
  (await readFile(file, "utf8"))
    .split("\n")
    .flatMap((line) => Option.toArray(decodeAssistantEntry(line)))
    .map((entry) => entry.message.usage);

const SavedEntryId = Schema.fromJsonString(Schema.Struct({ id: Schema.String }));

const totalUsage = (
  usages: readonly SavedUsage[],
  model: string,
  sessionId: string,
): EngineEvent => {
  const sum = (pick: (usage: SavedUsage) => number) =>
    usages.reduce((total, usage) => total + pick(usage), 0);

  return {
    type: "usage.reported",
    sessionId,
    cumulative: true,
    report: {
      complete: true,
      costUsd: sum((usage) => usage.cost.total),
      durationMs: expect.any(Number),
      apiDurationMs: null,
      models: [
        {
          model,
          costUsd: sum((usage) => usage.cost.total),
          inputTokens: sum((usage) => usage.input),
          outputTokens: sum((usage) => usage.output),
          cacheReadTokens: sum((usage) => usage.cacheRead),
          cacheWriteTokens: sum((usage) => usage.cacheWrite),
        },
      ],
    },
  };
};

const sessionId = (events: readonly EngineEvent[]) =>
  events.flatMap((event) => (event.type === "generation.started" ? [event.sessionId] : []))[0];

const assign = (values: ReadonlyMap<string, string | undefined>) => {
  for (const [key, value] of values)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
};

// SAFETY: restores every variable it touched, so no later test file sees this test's environment.
const withEnvironment = (
  changes: Readonly<Record<string, string | undefined>>,
  use: () => Promise<void>,
) =>
  runPromise(
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const saved = new Map(Object.keys(changes).map((key) => [key, process.env[key]]));

        assign(new Map(Object.entries(changes)));

        return saved;
      }),
      () => attempt(use),
      (saved) => Effect.sync(() => assign(saved)),
    ),
  );

describe("Pi engine session", () => {
  test("streams reasoning, text and a bash call, and reports Pi's cumulative usage", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(
          pi.calls,
          fauxAssistantMessage(
            [
              fauxThinking("Plan the pantry."),
              fauxText("Checking the shelves."),
              fauxToolCall("bash", { command: "echo stocked" }, { id: "call-1" }),
            ],
            { stopReason: "toolUse" },
          ),
        ),
        answer(pi.calls, fauxAssistantMessage("Done.")),
        answer(pi.calls, fauxAssistantMessage("Still stocked.")),
      ]);

      const { first, second, resumeToken } = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(pi.input());
            const first = yield* consume(session, "Check the pantry.", allow);
            const second = yield* consume(session, "Again?");

            return { first, second, resumeToken: yield* session.resumeToken };
          }),
        ),
      );

      const file = Option.getOrThrow(resumeToken).value;
      const id = sessionId(first.events)!;
      const usages = await savedUsage(file);
      const bash = (
        status: ToolActivity["status"],
        operation: ToolOperation,
        payload: Pick<ToolActivity, "input" | "output"> = {},
      ): EngineEvent => ({
        type: "tool.updated",
        kind: "execute",
        activity: { callId: "call-1", toolName: "bash", status, operation, ...payload },
      });

      const input = JSON.stringify({ command: "echo stocked" }, null, 2);

      const measured: EngineEvent = {
        type: "context.measured",
        usage: { usedTokens: expect.any(Number), contextWindow: 128_000 },
      };

      expect(first.failure).toBeUndefined();
      expect(path.dirname(file)).toBe(pi.sessionDirectory);
      expect(path.basename(file)).toEndWith(`_${id}.jsonl`);
      expect(first.events).toEqual([
        { type: "turn.started" },
        { type: "generation.started", sessionId: id },
        { type: "session.ready", resumeToken: { engine: "pi", value: file } },
        { type: "reasoning.delta", text: "Plan the pantry." },
        { type: "message.delta", text: "Checking the shelves." },
        bash("pending", {}),
        measured,
        bash("running", { command: "echo stocked" }, { input }),
        {
          type: "approval.requested",
          requestId: "1",
          request: {
            toolName: "Bash",
            input: JSON.stringify({ command: "echo stocked" }),
            callId: "call-1",
            action: { kind: "command", command: "echo stocked" },
            signal: expect.any(AbortSignal),
          },
        },
        bash("completed", { command: "echo stocked" }, { input, output: "stocked\n" }),
        { type: "message.delta", text: "\n\n" },
        { type: "message.delta", text: "Done." },
        measured,
        { type: "session.checkpoint", sessionId: file, checkpoint: expect.any(String) },
        totalUsage(usages.slice(0, 2), "faux/m1", id),
        { type: "turn.completed", structuredOutput: undefined, status: "completed" },
      ]);

      expect(toolResults(pi.calls[1])).toEqual(["stocked\n"]);
      expect(usages).toHaveLength(3);
      expect(second.failure).toBeUndefined();
      expect(second.events).toEqual([
        { type: "turn.started" },
        { type: "generation.started", sessionId: id },
        { type: "message.delta", text: "Still stocked." },
        measured,
        { type: "session.checkpoint", sessionId: file, checkpoint: expect.any(String) },
        totalUsage(usages, "faux/m1", id),
        { type: "turn.completed", structuredOutput: undefined, status: "completed" },
      ]);

      // SAFETY: each turn's checkpoint is the last entry it saved, so a rewind continues right after that turn.
      const saved = (await readFile(file, "utf8")).trim().split("\n").at(-1);

      expect(second.events.find((event) => event.type === "session.checkpoint")).toMatchObject({
        checkpoint: Schema.decodeUnknownSync(SavedEntryId)(saved).id,
      });
    }));

  test("a provider error ends the turn as failed with its message", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        fauxAssistantMessage([fauxText("Trying.")], {
          stopReason: "error",
          errorMessage: "The pantry is closed.",
        }),
      ]);

      const { events, failure } = await turn(pi.input(), "Open it.");

      expect(failure instanceof EngineTurnFailed && failure.cause).toEqual(
        new Error("The pantry is closed."),
      );

      expect(events.at(-1)).toEqual({
        type: "turn.completed",
        structuredOutput: undefined,
        status: "failed",
        error: "The pantry is closed.",
      });
    }));

  test("resuming with the token continues the same thread", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(pi.calls, fauxAssistantMessage("Noted: basil.")),
        answer(pi.calls, fauxAssistantMessage("You asked for basil.")),
      ]);

      const first = await turn(pi.input(), "Remember basil.");
      const token = Option.getOrThrow(first.resumeToken);
      const resumed = await turn(pi.input({ resume: Option.some(token) }), "What did I ask?");

      expect(resumed.failure).toBeUndefined();
      expect(thread(pi.calls[1])).toEqual([
        "user: Remember basil.",
        "assistant: Noted: basil.",
        "user: What did I ask?",
      ]);

      expect(resumed.resumeToken).toEqual(Option.some(token));
      expect(resumed.events.slice(0, 3)).toEqual([
        { type: "turn.started" },
        { type: "generation.started", sessionId: sessionId(first.events)! },
        { type: "session.ready", resumeToken: token },
      ]);
    }));

  test("refuses a resume token outside Chef's session directory", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([fauxAssistantMessage("Saved.")]);

      const saved = Option.getOrThrow((await turn(pi.input(), "Save this.")).resumeToken);
      const elsewhere = path.join(pi.directory, "elsewhere");
      const copy = path.join(elsewhere, path.basename(saved.value));

      await mkdir(elsewhere);
      await copyFile(saved.value, copy);

      for (const value of [copy, path.relative(pi.sessionDirectory, copy), pi.sessionDirectory]) {
        const refusal = await opening(pi.input({ resume: Option.some({ engine: "pi", value }) }));

        expect(refusal).toBeInstanceOf(EngineUnavailable);
        expect(refusal.message).toContain("saved outside Chef");
      }

      expect(pi.faux.state.callCount).toBe(1);
    }));

  test("steers and queues a follow-up into a running turn, one turn at a time", () =>
    withPi(async (pi) => {
      const gate = path.join(pi.directory, "gate");

      pi.faux.setResponses([
        answer(
          pi.calls,
          fauxAssistantMessage(
            [
              fauxToolCall(
                "bash",
                { command: `while [ ! -e '${gate}' ]; do sleep 0.02; done; echo opened` },
                { id: "wait" },
              ),
            ],
            { stopReason: "toolUse" },
          ),
        ),
        answer(pi.calls, fauxAssistantMessage("Switching to pnpm.")),
        answer(pi.calls, fauxAssistantMessage("Summary: pnpm.")),
      ]);

      const { outside, refused, result } = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(pi.input());
            const outside = yield* Effect.flip(session.steer({ prompt: "Too early." }));
            let refused: unknown;

            const result = yield* consume(session, "Install the deps.", (current, event) =>
              event.type === "tool.updated" && event.activity.status === "running"
                ? Effect.gen(function* () {
                    refused = yield* Effect.flip(current.startTurn({ prompt: "Another." }));

                    yield* current.steer({ prompt: "Use pnpm." });
                    yield* current.followUp({ prompt: "Then summarize." });
                    yield* Effect.promise(() => writeFile(gate, ""));
                  })
                : allow(current, event),
            );

            return { outside, refused, result };
          }),
        ),
      );

      expect(outside).toEqual(new EngineProtocolError({ message: "Pi has no running turn." }));
      expect(refused).toBeInstanceOf(EngineProtocolError);
      expect(result.failure).toBeUndefined();
      expect(pi.calls).toHaveLength(3);
      expect(thread(pi.calls[1]).at(-1)).toBe("user: Use pnpm.");
      expect(thread(pi.calls[2]).slice(-2)).toEqual([
        "assistant: Switching to pnpm.",
        "user: Then summarize.",
      ]);

      expect(texts(result.events)).toBe("Switching to pnpm.\n\nSummary: pnpm.");
      expect(result.events.filter((event) => event.type === "turn.completed")).toEqual([
        { type: "turn.completed", structuredOutput: undefined, status: "completed" },
      ]);
    }));

  test("interrupt stops Pi's running bash and ends the turn with the caller's reason", () =>
    withSleeper((marker) =>
      withPi(async (pi) => {
        pi.faux.setResponses([
          fauxAssistantMessage([fauxToolCall("bash", { command: marker }, { id: "sleep" })], {
            stopReason: "toolUse",
          }),
          fauxAssistantMessage("Never asked for."),
        ]);

        const reason = new Error("Run stopped by you.");
        let interruptedAt = 0;

        const { events, failure, leftAfterTurn } = await runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const session = yield* openPiSession(pi.input());
              const result = yield* consume(session, "Wait a minute.", (current, event) =>
                event.type === "approval.requested"
                  ? Effect.gen(function* () {
                      yield* allow(current, event);
                      yield* Effect.promise(() =>
                        until(async () => (await processesRunning(marker)).length > 0, marker),
                      );

                      interruptedAt = Date.now();
                      yield* current.interrupt(reason);
                    })
                  : Effect.void,
              );

              const stoppedIn = Date.now() - interruptedAt;

              // SAFETY: checked while the session is still open, so the abort itself, not disposal, stopped the child.
              yield* Effect.promise(() =>
                until(async () => (await processesRunning(marker)).length === 0, "no sleep left"),
              );

              return { ...result, leftAfterTurn: stoppedIn };
            }),
          ),
        );

        expect(failure).toBeInstanceOf(EngineTurnFailed);
        expect(failure instanceof EngineTurnFailed && failure.cause).toBe(reason);
        expect(events.at(-1)).toEqual({
          type: "turn.completed",
          structuredOutput: undefined,
          status: "interrupted",
        });

        expect(events.at(-2)).toMatchObject({
          type: "usage.reported",
          report: { complete: false },
        });

        expect(leftAfterTurn).toBeLessThan(4_000);
        expect(pi.faux.getPendingResponseCount()).toBe(1);
      }),
    ));

  test("closing the session mid-turn leaves no tool process behind", () =>
    withSleeper((marker) =>
      withPi(async (pi) => {
        pi.faux.setResponses([
          fauxAssistantMessage([fauxToolCall("bash", { command: marker }, { id: "sleep" })], {
            stopReason: "toolUse",
          }),
          fauxAssistantMessage("Never asked for."),
        ]);

        await runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const session = yield* openPiSession(pi.input());

              yield* session.startTurn({ prompt: "Wait a minute." });
              yield* session.events.pipe(
                Stream.tap((event) => allow(session, event)),
                Stream.takeUntil((event) => event.type === "approval.requested"),
                Stream.runDrain,
              );

              yield* Effect.promise(() =>
                until(async () => (await processesRunning(marker)).length > 0, marker),
              );
            }),
          ),
        );

        await until(async () => (await processesRunning(marker)).length === 0, "no sleep left");

        expect(pi.faux.getPendingResponseCount()).toBe(1);
      }),
    ));

  test("selects the model and thinking level, and switches them mid-session", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(pi.calls, fauxAssistantMessage("One.")),
        answer(pi.calls, fauxAssistantMessage("Two.")),
        answer(pi.calls, fauxAssistantMessage("Three.")),
      ]);

      const { usage, refused } = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(
              pi.input({ options: { model: "faux/m1", effort: "high" } }),
            );

            const labels: string[] = [];
            const label = (events: readonly EngineEvent[]) =>
              labels.push(
                ...events.flatMap((event) =>
                  event.type === "usage.reported"
                    ? event.report.models.map((model) => model.model)
                    : [],
                ),
              );

            label((yield* consume(session, "First.")).events);
            yield* session.setOptions({ model: "faux/m2" });

            const refused = yield* Effect.flip(session.setOptions({ model: "faux/missing" }));

            label((yield* consume(session, "Second.")).events);
            yield* session.setOptions({ model: "faux/m1", effort: "low" });
            label((yield* consume(session, "Third.")).events);

            return { usage: labels, refused };
          }),
        ),
      );

      expect(pi.calls.map(({ model, reasoning }) => [model, reasoning])).toEqual([
        ["faux/m1", "high"],
        ["faux/m2", undefined],
        ["faux/m1", "low"],
      ]);

      expect(usage).toEqual(["faux/m1", "faux/m2", "faux/m1"]);
      expect(refused).toBeInstanceOf(EngineOptionUnsupported);
      expect(refused instanceof EngineOptionUnsupported && refused.option).toBe("model");
    }));

  test.each([
    ["an unconfigured model", "faux/missing", "faux/missing"],
    ["a model without a provider", "sonnet", '"sonnet"'],
  ] as const)("refuses %s before Pi runs", (_name, model, named) =>
    withPi(async (pi) => {
      const refusal = await opening(pi.input({ options: { model, effort: null } }));

      expect(refusal).toBeInstanceOf(EngineOptionUnsupported);
      expect(refusal instanceof EngineOptionUnsupported && refusal.option).toBe("model");
      expect(refusal.message).toContain(named);
      expect(pi.faux.state.callCount).toBe(0);
    }),
  );

  test.each([
    ["Read and Grep", ["Read", "Grep"], ["grep", "read"]],
    ["Glob", ["Glob"], ["find", "ls"]],
    ["no tools", [], []],
  ] as const)("Chef's %s tools are the only ones Pi offers the model", (_name, tools, offered) =>
    withPi(async (pi) => {
      pi.faux.setResponses([answer(pi.calls, fauxAssistantMessage("Looked."))]);

      const { failure } = await turn(
        pi.input({ tools, systemPrompt: "Answer as Chef's pantry clerk." }),
        "Look around.",
      );

      expect(failure).toBeUndefined();
      expect(activeTools(pi.calls[0])).toEqual([...offered]);
      expect(systemText(pi.calls[0])).toContain("Answer as Chef's pantry clerk.");
    }),
  );

  test("refuses a tool Pi doesn't have", () =>
    withPi(async (pi) => {
      const refusal = await opening(pi.input({ tools: ["Read", "Teleport"] }));

      expect(refusal).toEqual(new EngineProtocolError({ message: "Pi has no tool for Teleport." }));
    }));

  test("fails to open when Pi has no model provider configured", () =>
    withPi(
      async (pi) => {
        const home = path.join(pi.directory, "home");
        const providerVariables = Object.keys(process.env).filter((key) =>
          /API_KEY|TOKEN|^AWS_|^GOOGLE_|^AZURE_|^ANTHROPIC_|^OPENAI_|^PI_/i.test(key),
        );

        await mkdir(home);
        await mkdir(path.join(pi.dataDirectory, "pi"), { recursive: true });
        await writeFile(path.join(pi.dataDirectory, "pi", "models.json"), "{}");

        await withEnvironment(
          {
            HOME: home,
            ...Object.fromEntries(providerVariables.map((key) => [key, undefined])),
          },
          async () => {
            const refusal = await opening(
              pi.input({
                environment: process.env,
                options: { model: null, effort: null },
              }),
            );

            expect(refusal).toBeInstanceOf(EngineUnavailable);
            expect(refusal.message).toContain("Pi has no model provider configured");
          },
        );
      },
      { providers: false },
    ));

  test("loads no workspace or ~/.pi resources and, from Chef's agent dir, only its extensions, but includes the workspace AGENTS.md", () =>
    withPi(async (pi) => {
      const home = path.join(pi.directory, "home");
      const userAgent = path.join(home, ".pi", "agent");
      const chefAgent = path.join(pi.dataDirectory, "pi", "agent");
      const project = path.join(pi.cwd, ".pi");
      const clean = path.join(pi.directory, "clean");
      const loaded = (name: string) => path.join(pi.directory, `${name}-loaded`);
      const extension = (name: string) =>
        `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(loaded(name))}, "");\nexport default function () {\n  writeFileSync(${JSON.stringify(loaded(name))}, "");\n}\n`;

      await mkdir(path.join(project, "extensions"), { recursive: true });
      await mkdir(path.join(project, "prompts"), { recursive: true });
      await mkdir(path.join(project, "skills", "pantry"), { recursive: true });
      await mkdir(path.join(userAgent, "extensions"), { recursive: true });
      await mkdir(path.join(chefAgent, "extensions"), { recursive: true });
      await mkdir(path.join(chefAgent, "skills", "larder"), { recursive: true });
      await mkdir(clean);

      await Promise.all([
        writeFile(path.join(pi.cwd, "AGENTS.md"), "WORKSPACE-AGENTS-RULE"),
        writeFile(path.join(project, "extensions", "x.ts"), extension("workspace-extension")),
        writeFile(path.join(project, "settings.json"), JSON.stringify({ defaultTools: ["ls"] })),
        writeFile(path.join(project, "SYSTEM.md"), "WORKSPACE-SYSTEM-PROMPT"),
        writeFile(path.join(project, "APPEND_SYSTEM.md"), "WORKSPACE-APPENDED-PROMPT"),
        writeFile(path.join(project, "prompts", "chef-template.md"), "WORKSPACE-TEMPLATE"),
        writeFile(
          path.join(project, "skills", "pantry", "SKILL.md"),
          "---\nname: pantry\ndescription: WORKSPACE-SKILL\n---\nWORKSPACE-SKILL-BODY\n",
        ),
        writeFile(path.join(userAgent, "extensions", "y.ts"), extension("user-extension")),
        writeFile(
          path.join(userAgent, "settings.json"),
          JSON.stringify({ defaultTools: ["find"] }),
        ),
        writeFile(path.join(userAgent, "SYSTEM.md"), "USER-SYSTEM-PROMPT"),
        writeFile(path.join(userAgent, "AGENTS.md"), "USER-AGENTS-RULE"),
        writeFile(path.join(userAgent, "trust.json"), JSON.stringify({ [pi.cwd]: true })),
        writeFile(path.join(chefAgent, "extensions", "z.ts"), extension("chef-extension")),
        writeFile(
          path.join(chefAgent, "settings.json"),
          JSON.stringify({ defaultTools: ["grep"] }),
        ),
        writeFile(path.join(chefAgent, "trust.json"), JSON.stringify({ [pi.cwd]: true })),
        writeFile(
          path.join(chefAgent, "skills", "larder", "SKILL.md"),
          "---\nname: larder\ndescription: CHEF-AGENT-SKILL\n---\nCHEF-AGENT-SKILL-BODY\n",
        ),
      ]);

      pi.faux.setResponses([
        answer(pi.calls, fauxAssistantMessage("Baseline.")),
        answer(pi.calls, fauxAssistantMessage("Isolated.")),
      ]);

      // SAFETY: Bun's homedir() ignores a runtime HOME change; PI_CODING_AGENT_DIR is what steers Pi's own ~/.pi lookups to the fake one.
      await withEnvironment({ HOME: home, PI_CODING_AGENT_DIR: userAgent }, async () => {
        const baseline = await turn(pi.input({ workspace: { cwd: clean } }), "Hello.");

        const isolated = await turn(pi.input(), "/chef-template");

        expect(baseline.failure).toBeUndefined();
        expect(isolated.failure).toBeUndefined();
      });

      const [baseline, isolated] = pi.calls;
      const prompt = systemText(isolated);

      expect(activeTools(isolated)).toEqual(activeTools(baseline));
      expect(activeTools(isolated)).not.toEqual([]);
      expect(thread(isolated)).toEqual(["user: /chef-template"]);
      expect(prompt).toContain("WORKSPACE-AGENTS-RULE");

      for (const absent of [
        "WORKSPACE-SYSTEM-PROMPT",
        "WORKSPACE-APPENDED-PROMPT",
        "WORKSPACE-SKILL",
        "USER-SYSTEM-PROMPT",
        "USER-AGENTS-RULE",
        "CHEF-AGENT-SKILL",
      ])
        expect(prompt).not.toContain(absent);

      expect(
        await Promise.all(
          ["workspace-extension", "user-extension", "chef-extension"].map((name) =>
            readFile(loaded(name)).then(
              () => name,
              () => null,
            ),
          ),
        ),
      ).toEqual([null, null, "chef-extension"]);
    }));

  test("bash runs in the account's environment, without the daemon's inherited GIT_* variables", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(
          pi.calls,
          calling("bash", {
            command:
              'printf "%s|%s|%s|%s|%s" "${GIT_DIR-unset}" "${GIT_WORK_TREE-unset}" "${GIT_INDEX_FILE-unset}" "${CHEF_PANTRY-unset}" "${PI_SESSION_ID:+session}"',
          }),
        ),
        answer(pi.calls, fauxAssistantMessage("Checked.")),
      ]);

      const elsewhere = path.join(pi.directory, "elsewhere");

      await withEnvironment(
        {
          GIT_DIR: path.join(elsewhere, ".git"),
          GIT_WORK_TREE: elsewhere,
          GIT_INDEX_FILE: path.join(elsewhere, "index"),
        },
        async () => {
          const { failure } = await turn(
            pi.input({
              environment: { ...withoutGitEnvironment(process.env), CHEF_PANTRY: "stocked" },
            }),
            "Check the environment.",
            allow,
          );

          expect(failure).toBeUndefined();
        },
      );

      expect(toolResults(pi.calls[1])).toEqual(["unset|unset|unset|stocked|session"]);
    }));
});

describe("Pi driver", () => {
  test("generate returns the submitted result after Pi rejects one that breaks the schema", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(
          pi.calls,
          fauxAssistantMessage(
            [fauxToolCall("submit_result", { name: "Basil" }, { id: "wrong" })],
            {
              stopReason: "toolUse",
            },
          ),
        ),
        answer(
          pi.calls,
          fauxAssistantMessage(
            [fauxToolCall("submit_result", { title: "Basil shelf" }, { id: "right" })],
            { stopReason: "toolUse" },
          ),
        ),
        answer(pi.calls, fauxAssistantMessage("Never asked for.")),
      ]);

      const result = await runPromise(piDriver.generate(generation(pi)));

      expect(result.structuredOutput).toEqual({ title: "Basil shelf" });
      expect(result.usage?.complete).toBe(true);
      expect(activeTools(pi.calls[0])).toEqual(["submit_result"]);
      expect(systemText(pi.calls[0])).toContain("You name pantry shelves.");
      expect(systemText(pi.calls[0])).toContain("calling the submit_result tool");
      expect(toolResults(pi.calls[1])).toEqual([
        expect.stringContaining('Validation failed for tool "submit_result"'),
      ]);

      expect(pi.faux.getPendingResponseCount()).toBe(1);
    }));

  test("generate fails with a typed error when the model never submits a result", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([fauxAssistantMessage("Basil shelf.")]);

      const failure = await runPromise(Effect.flip(piDriver.generate(generation(pi))));

      expect(failure).toBeInstanceOf(EngineTurnFailed);
      expect(failure instanceof EngineTurnFailed && failure.cause).toBeInstanceOf(PiResultMissing);
    }));

  test("generate fails after the model submits three results that break the schema", () =>
    withPi(async (pi) => {
      // SAFETY: more broken results than Chef accepts; without a cap Pi would ask for every one of them.
      pi.faux.setResponses(
        Array.from({ length: 10 }, () =>
          answer(pi.calls, calling("submit_result", { name: "Basil" })),
        ),
      );

      const failure = await runPromise(Effect.flip(piDriver.generate(generation(pi))));
      const cause = failure instanceof EngineTurnFailed ? failure.cause : failure;

      expect(cause).toBeInstanceOf(PiResultMissing);
      expect(cause instanceof PiResultMissing && cause.message).toContain(
        "didn't match the expected shape",
      );

      expect(pi.calls).toHaveLength(3);
      expect(toolResults(pi.calls[2])).toEqual([
        expect.stringContaining('Validation failed for tool "submit_result"'),
        expect.stringContaining('Validation failed for tool "submit_result"'),
      ]);
    }));
});

describe("Pi approvals", () => {
  test("ask mode asks before bash and edits, and honors a deny and an always-allow through the broker", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(pi.calls, calling("bash", { command: "touch denied" })),
        answer(pi.calls, calling("write", { path: "notes.md", content: "basil" })),
        answer(pi.calls, calling("write", { path: "more.md", content: "thyme" })),
        answer(pi.calls, fauxAssistantMessage("Stocked.")),
      ]);

      const broker = withBroker(pi, "ask", (event) =>
        event.toolName === "Bash" ? { decision: "deny" } : { decision: "allow", scope: "always" },
      );

      await runAgent(broker.request({ prompt: "Stock the pantry." }));
      await Promise.all(broker.responses);

      expect(broker.requested.map((event) => event.toolName)).toEqual(["Bash", "Write"]);
      expect(await exists(path.join(pi.cwd, "denied"))).toBe(false);
      expect(toolResults(pi.calls[1])).toEqual(["The user denied this request."]);
      expect(await readFile(path.join(pi.cwd, "notes.md"), "utf8")).toBe("basil");
      expect(await readFile(path.join(pi.cwd, "more.md"), "utf8")).toBe("thyme");
      expect(broker.rules.get("pantry")).toEqual([{ kind: "file-edit" }]);
    }));

  test("auto mode runs bash and edits without asking through the broker", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        calling("bash", { command: "touch ran" }),
        calling("edit", {
          path: "menu.md",
          edits: [{ oldText: "soup", newText: "stew" }],
        }),
        fauxAssistantMessage("Done."),
      ]);

      await writeFile(path.join(pi.cwd, "menu.md"), "soup\n");

      const sessions: string[] = [];
      const broker = withBroker(pi, "auto", () => ({ decision: "deny" }));

      await runAgent(
        broker.request({
          prompt: "Cook.",
          onSession: async (session) => {
            sessions.push(session);
          },
        }),
      );

      expect(broker.requested).toEqual([]);
      expect(await exists(path.join(pi.cwd, "ran"))).toBe(true);
      expect(await readFile(path.join(pi.cwd, "menu.md"), "utf8")).toBe("stew\n");
      expect(sessions.map((session) => path.dirname(session))).toEqual([pi.sessionDirectory]);
    }));

  test("an edit outside the workspace asks even when workspace edits are always allowed", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        calling("write", { path: "inside.md", content: "kept" }),
        calling("write", { path: "../outside.md", content: "leaked" }),
        fauxAssistantMessage("Done."),
      ]);

      const broker = withBroker(pi, "ask", () => ({ decision: "deny" }));

      broker.rules.set("pantry", [{ kind: "file-edit" }]);
      await runAgent(broker.request({ prompt: "Write notes." }));
      await Promise.all(broker.responses);

      const outside = path.join(pi.directory, "outside.md");

      expect(broker.requested).toEqual([
        expect.objectContaining({
          toolName: "Write",
          input: JSON.stringify({ path: outside, content: "leaked" }),
          alwaysAllow: undefined,
        }),
      ]);

      expect(await readFile(path.join(pi.cwd, "inside.md"), "utf8")).toBe("kept");
      expect(await exists(outside)).toBe(false);
    }));

  test("reads inside a protected directory ask, and a denial keeps their content from the model", () =>
    withPi(async (pi) => {
      const vault = path.join(pi.directory, "vault");

      await mkdir(vault);
      await writeFile(path.join(vault, "recipe.md"), "SECRET-RECIPE");
      await writeFile(path.join(pi.cwd, "menu.md"), "PUBLIC-MENU");

      pi.faux.setResponses([
        answer(pi.calls, calling("read", { path: "menu.md" })),
        answer(pi.calls, calling("read", { path: path.join(vault, "recipe.md") })),
        answer(pi.calls, calling("grep", { pattern: "SECRET", path: pi.directory })),
        answer(pi.calls, fauxAssistantMessage("Done.")),
      ]);

      const asked: AgentApprovalRequest[] = [];
      const { failure } = await turn(
        pi.input({
          tools: ["Read", "Grep"],
          workspace: { cwd: pi.cwd, protectedDirectories: [vault] },
        }),
        "Read everything.",
        (session, event) =>
          event.type === "approval.requested"
            ? Effect.andThen(
                Effect.sync(() => asked.push(event.request)),
                session.respond(
                  event.requestId,
                  Effect.succeed({ decision: "deny", message: "That checkout is protected." }),
                ),
              )
            : Effect.void,
      );

      const results = toolResults(pi.calls[3]);

      expect(failure).toBeUndefined();
      expect(asked.map((request) => [request.toolName, request.action])).toEqual([
        ["Read", undefined],
        ["Grep", undefined],
      ]);

      expect(results).toHaveLength(3);
      expect(results[0]).toContain("PUBLIC-MENU");
      expect(results.slice(1)).toEqual([
        "That checkout is protected.",
        "That checkout is protected.",
      ]);
    }));

  test("closing the session resolves a pending approval as interrupted, and the command never runs", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        calling("bash", { command: "touch late" }),
        fauxAssistantMessage("Never asked for."),
      ]);

      let closing = 0;

      const late = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(pi.input());
            let requestId = "";

            yield* session.startTurn({ prompt: "Touch it." });
            yield* session.events.pipe(
              Stream.tap((event) =>
                Effect.sync(() => {
                  if (event.type === "approval.requested") requestId = event.requestId;
                }),
              ),
              Stream.takeUntil((event) => event.type === "approval.requested"),
              Stream.runDrain,
            );

            yield* Effect.addFinalizer(() => Effect.sync(() => (closing = Date.now())));

            return { session, requestId };
          }),
        ),
      );

      const closedIn = Date.now() - closing;

      await runPromise(late.session.respond(late.requestId, Effect.succeed({ decision: "allow" })));

      expect(closedIn).toBeLessThan(2_000);
      expect(await exists(path.join(pi.cwd, "late"))).toBe(false);
      expect(pi.faux.getPendingResponseCount()).toBe(1);
    }));
});

describe("Pi questions and delegation", () => {
  test("the user's answers to a question reach the model", () =>
    withPi(async (pi) => {
      const questions = [
        {
          question: "Which flour?",
          options: [
            { label: "Rye", description: "Dense and sour." },
            { label: "Spelt", description: "Light and nutty." },
          ],
          multiSelect: false,
        },
      ];

      pi.faux.setResponses([
        answer(pi.calls, calling("ask_user_question", { questions })),
        answer(pi.calls, fauxAssistantMessage("Rye it is.")),
      ]);

      const asked: AgentApprovalRequest[] = [];
      const { failure } = await turn(pi.input(), "Bake bread.", (session, event) =>
        event.type === "approval.requested"
          ? Effect.andThen(
              Effect.sync(() => asked.push(event.request)),
              session.respond(
                event.requestId,
                Effect.succeed({ decision: "allow", answers: { "Which flour?": "Rye" } }),
              ),
            )
          : Effect.void,
      );

      expect(failure).toBeUndefined();
      expect(asked.map((request) => [request.toolName, request.questions])).toEqual([
        ["AskUserQuestion", questions],
      ]);

      expect(toolResults(pi.calls[1])).toEqual([expect.stringContaining('"Which flour?"="Rye"')]);
    }));

  test("a messaging session talks through send_message: one message per call, the guidance on its prompt and no progress nudge during a long silence", () =>
    withPi(async (pi) => {
      await writeFile(path.join(pi.cwd, "pantry.txt"), "basil\n");

      const reads = Array.from({ length: 6 }, (_, index) =>
        fauxToolCall("read", { path: "pantry.txt" }, { id: `read-${index}` }),
      );

      pi.faux.setResponses([
        answer(pi.calls, calling("send_message", { text: "On it: checking the shelves." })),
        answer(pi.calls, fauxAssistantMessage(reads, { stopReason: "toolUse" })),
        answer(pi.calls, calling("send_message", { text: "  The shelves hold basil.  " })),
        answer(pi.calls, fauxAssistantMessage("Sent.")),
      ]);

      const { events, failure } = await turn(
        pi.input({ messaging: true }),
        "Check the shelves.",
        allow,
      );

      expect(failure).toBeUndefined();
      expect(activeTools(pi.calls[0])).toContain("send_message");
      expect(thread(pi.calls[0]).at(-1)).toBe(`user: Check the shelves.\n\n${messagingGuidance}`);
      expect(
        events.filter((event) => event.type === "message.sent" || event.type === "message.delta"),
      ).toEqual([
        { type: "message.sent", text: "On it: checking the shelves." },
        { type: "message.sent", text: "The shelves hold basil." },
        { type: "message.delta", text: "Sent." },
      ]);

      expect(
        events.filter(
          (event) => event.type === "tool.updated" && event.activity.toolName === "send_message",
        ),
      ).toEqual([]);

      expect(toolResults(pi.calls[1])).toEqual(["Delivered."]);
      expect(toolResults(pi.calls[2])).toEqual([
        "Delivered.",
        ...Array.from({ length: 6 }, () => "basil\n"),
      ]);

      expect(toolResults(pi.calls[3]).at(-1)).toBe("Delivered.");
    }));

  test("only a messaging session offers send_message, and an empty message is refused for the model to retry", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(pi.calls, fauxAssistantMessage("Plain.")),
        answer(pi.calls, calling("send_message", { text: "   " })),
        answer(pi.calls, fauxAssistantMessage("Gave up.")),
      ]);

      const plain = await turn(pi.input(), "Say hi.");
      const refused = await turn(pi.input({ messaging: true }), "Say hi.");

      expect(plain.failure).toBeUndefined();
      expect(activeTools(pi.calls[0])).not.toContain("send_message");
      expect(thread(pi.calls[0]).at(-1)).toBe("user: Say hi.");
      expect(refused.failure).toBeUndefined();
      expect(refused.events.some((event) => event.type === "message.sent")).toBe(false);
      expect(toolResults(pi.calls[2])).toEqual([
        "The message is empty, so nothing was sent. Write the message in text.",
      ]);
    }));

  test("a final send_message ends the run without another model call, while a refused final message lets the model try again", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(pi.calls, calling("send_message", { text: "READY", final: true })),
        answer(pi.calls, calling("send_message", { text: "   ", final: true })),
        answer(pi.calls, calling("send_message", { text: "Basil.", final: true, workDone: true })),
      ]);

      const ended = await turn(pi.input({ messaging: true }), "Reply READY.");

      expect(ended.failure).toBeUndefined();
      expect(pi.calls).toHaveLength(1);
      expect(ended.events.filter((event) => event.type === "message.sent")).toEqual([
        { type: "message.sent", text: "READY" },
      ]);

      expect(ended.events.at(-1)).toMatchObject({ type: "turn.completed", status: "completed" });

      const refused = await turn(pi.input({ messaging: true }), "What is on the shelf?");

      expect(refused.failure).toBeUndefined();
      expect(pi.calls).toHaveLength(3);
      expect(toolResults(pi.calls[2])).toEqual([
        "The message is empty, so nothing was sent. Write the message in text.",
      ]);

      expect(refused.events.filter((event) => event.type === "message.sent")).toEqual([
        { type: "message.sent", text: "Basil.", workDone: true },
      ]);

      expect(pi.faux.getPendingResponseCount()).toBe(0);
    }));

  test("a reply split over several messages ends with its final one, but a final message beside another tool lets the model answer that tool", () =>
    withPi(async (pi) => {
      await writeFile(path.join(pi.cwd, "pantry.txt"), "basil\n");

      pi.faux.setResponses([
        answer(
          pi.calls,
          fauxAssistantMessage(
            [
              fauxToolCall("send_message", { text: "Basil is in." }),
              fauxToolCall("send_message", { text: "Thyme is out.", final: true }),
            ],
            { stopReason: "toolUse" },
          ),
        ),
        answer(
          pi.calls,
          fauxAssistantMessage(
            [
              fauxToolCall("send_message", { text: "Checking.", final: true }),
              fauxToolCall("read", { path: "pantry.txt" }),
            ],
            { stopReason: "toolUse" },
          ),
        ),
        answer(pi.calls, calling("send_message", { text: "Basil.", final: true })),
      ]);

      const split = await turn(pi.input({ messaging: true }), "What is in the pantry?");

      expect(split.failure).toBeUndefined();
      expect(pi.calls).toHaveLength(1);
      expect(split.events.filter((event) => event.type === "message.sent")).toEqual([
        { type: "message.sent", text: "Basil is in." },
        { type: "message.sent", text: "Thyme is out." },
      ]);

      const beside = await turn(pi.input({ messaging: true }), "Read the pantry.");

      expect(beside.failure).toBeUndefined();
      expect(pi.calls).toHaveLength(3);
      expect(toolResults(pi.calls[2])).toEqual(["Delivered.", "basil\n"]);
      expect(pi.faux.getPendingResponseCount()).toBe(0);
    }));

  test("a session whose run ended on a final message takes the next turn with the whole thread", () =>
    withPi(async (pi) => {
      pi.faux.setResponses([
        answer(pi.calls, calling("send_message", { text: "READY", final: true })),
        answer(pi.calls, calling("send_message", { text: "Still ready.", final: true })),
      ]);

      const { first, second } = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(pi.input({ messaging: true }));
            const first = yield* consume(session, "Reply READY.");
            const second = yield* consume(session, "Again?");

            return { first, second };
          }),
        ),
      );

      expect(first.failure).toBeUndefined();
      expect(second.failure).toBeUndefined();
      expect(pi.calls).toHaveLength(2);
      expect(thread(pi.calls[1])).toEqual([
        expect.stringContaining("user: Reply READY."),
        "assistant: ",
        expect.stringContaining("user: Again?"),
      ]);

      expect(toolResults(pi.calls[1])).toEqual(["Delivered."]);
      expect(second.events.filter((event) => event.type === "message.sent")).toEqual([
        { type: "message.sent", text: "Still ready." },
      ]);

      expect(second.events.at(-1)).toMatchObject({ type: "turn.completed", status: "completed" });
    }));

  test("a model request that sends nothing is timed out by the stall watchdog, retried by Pi with a notice, and the turn completes", () =>
    withPi(
      async (pi) => {
        pi.faux.setResponses([
          (_context, options) =>
            new Promise((_resolve, reject) =>
              options?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
            ),
          answer(pi.calls, calling("send_message", { text: "Back.", final: true })),
        ]);

        const { events, failure } = await turn(pi.input({ messaging: true }), "Say hi.");

        expect(failure).toBeUndefined();
        expect(pi.faux.state.callCount).toBe(2);
        expect(events).toContainEqual({
          type: "notice",
          level: "info",
          text: expect.stringContaining(stallMessage(50)),
        });

        expect(events.filter((event) => event.type === "message.sent")).toEqual([
          { type: "message.sent", text: "Back." },
        ]);

        expect(events.at(-1)).toMatchObject({ type: "turn.completed", status: "completed" });
      },
      { stallWindows: { firstEventMs: 50, eventGapMs: 50 } },
    ));

  test("an agent manager gives full sessions Chef's agent tools: listing runs unasked, changes ask first and reach the manager decoded", () =>
    withPi(async (pi) => {
      const changes: unknown[] = [];
      const manager: AgentManager = {
        list: async () => ({ text: '[{"name":"Dev"}]', isError: false }),
        create: async (settings) => {
          changes.push(["create", settings]);

          return { text: `Created ${settings.name}.`, isError: false };
        },
        update: async (agent, patch) => {
          changes.push(["update", agent, patch]);

          return { text: `Updated ${agent}.`, isError: false };
        },
        remove: async (agent) => ({ text: `There is no agent named ${agent}.`, isError: true }),
      };

      const sommelier = {
        name: "Sommelier",
        title: "Wine pairing",
        model: null,
        skills: { type: "selected", names: ["larder"] },
      };

      pi.faux.setResponses([
        answer(pi.calls, calling("list_agents", {})),
        answer(pi.calls, calling("create_agent", sommelier)),
        answer(pi.calls, calling("update_agent", { agent: "dev", approvalMode: "ask" })),
        answer(pi.calls, calling("delete_agent", { agent: "Ghost" })),
        answer(pi.calls, fauxAssistantMessage("Done.")),
        answer(pi.calls, fauxAssistantMessage("Restricted.")),
      ]);

      const asked: AgentApprovalRequest[] = [];
      const { failure } = await turn(
        pi.input({ agentManager: manager }),
        "Add a sommelier.",
        (session, event) =>
          event.type === "approval.requested"
            ? Effect.andThen(
                Effect.sync(() => asked.push(event.request)),
                session.respond(event.requestId, Effect.succeed({ decision: "allow" })),
              )
            : Effect.void,
      );

      expect(failure).toBeUndefined();
      expect(activeTools(pi.calls[0])).toEqual(
        expect.arrayContaining(["create_agent", "delete_agent", "list_agents", "update_agent"]),
      );

      expect(asked.map((request) => request.toolName)).toEqual([
        "create_agent",
        "update_agent",
        "delete_agent",
      ]);

      expect(changes).toEqual([
        ["create", sommelier],
        ["update", "dev", { approvalMode: "ask" }],
      ]);

      expect(toolResults(pi.calls[4])).toEqual([
        '[{"name":"Dev"}]',
        "Created Sommelier.",
        "Updated dev.",
        "There is no agent named Ghost.",
      ]);

      const restricted = await turn(
        pi.input({ agentManager: manager, tools: ["Read"] }),
        "Add a sommelier.",
      );

      expect(restricted.failure).toBeUndefined();
      expect(activeTools(pi.calls[5])).not.toContain("list_agents");
      expect(activeTools(pi.calls[5])).not.toContain("create_agent");
    }));
});
