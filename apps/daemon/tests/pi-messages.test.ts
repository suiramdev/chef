/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import {
  fauxProvider,
  type FauxModelDefinition,
  type ThinkingLevelMap,
} from "@earendil-works/pi-ai";
import { Option } from "effect";

import { EngineConnectionLost, type EngineEvent } from "../src/engines/engine";
import { piAgentModel } from "../src/engines/pi/accounts";
import {
  beginPiTurn,
  idlePiState,
  interruptPiTurn,
  mapPiRecord,
  piContextUsage,
  piToolKind,
  piToolOperation,
  piUsage,
  PiTurnOutcome,
  type PiRecord,
  type PiTurnState,
} from "../src/engines/pi/messages";
import type { PiModel } from "../src/engines/pi/sdk";
import { piModelSelection } from "../src/engines/pi/session-models";
import { stallMessage } from "../src/engines/pi/stream-watchdog";

// SAFETY: these builders follow the shapes of the SDK's AgentSessionEvent, which Chef subscribes to.
const assistantStart = (): PiRecord => ({
  type: "message_start",
  message: { role: "assistant", content: [] },
});

function assistantEnd(stopReason = "stop", errorMessage?: string): PiRecord {
  const message: {
    role: string;
    provider: string;
    model: string;
    stopReason: string;
    errorMessage?: string;
  } = {
    role: "assistant",
    provider: "faux",
    model: "m1",
    stopReason,
  };

  if (errorMessage !== undefined) message.errorMessage = errorMessage;

  return { type: "message_end", message };
}

const textDelta = (delta: string): PiRecord => ({
  type: "message_update",
  assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta },
});

const thinkingDelta = (delta: string): PiRecord => ({
  type: "message_update",
  assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta },
});

const toolCallStart = (call: { id?: string; name?: string }): PiRecord => ({
  type: "message_update",
  assistantMessageEvent: {
    type: "toolcall_start",
    contentIndex: 1,
    partial: {
      content: [
        { type: "text", text: "Looking." },
        { type: "toolCall", arguments: {}, ...call },
      ],
    },
  },
});

const toolCallEnd = (id: string, name: string): PiRecord => ({
  type: "message_update",
  assistantMessageEvent: {
    type: "toolcall_end",
    contentIndex: 1,
    toolCall: { type: "toolCall", id, name, arguments: {} },
  },
});

const toolStart = (
  id: string,
  name: string,
  args: Readonly<Record<string, string | number>>,
): PiRecord => ({
  type: "tool_execution_start",
  toolCallId: id,
  toolName: name,
  args,
});

const toolEnd = (id: string, name: string, isError = false): PiRecord => ({
  type: "tool_execution_end",
  toolCallId: id,
  toolName: name,
  result: { content: [] },
  isError,
});

const settled = (aborted = false): PiRecord => ({ type: "agent_settled", aborted });

function replay(records: ReadonlyArray<PiRecord>, state: PiTurnState = beginPiTurn(idlePiState)) {
  const events: EngineEvent[] = [];
  let outcome = Option.none<PiTurnOutcome>();

  for (const record of records) {
    const mapped = mapPiRecord(state, record);

    state = mapped.state;
    events.push(...mapped.events);

    if (Option.isSome(mapped.outcome)) outcome = mapped.outcome;
  }

  return { state, events, outcome };
}

const statuses = (events: readonly EngineEvent[]) =>
  events.flatMap((event) =>
    event.type === "tool.updated" ? [[event.activity.callId, event.activity.status]] : [],
  );

describe("Pi tool mapping", () => {
  test.each([
    ["bash", { command: "npm test" }, "execute", { command: "npm test" }],
    ["read", { path: "src/a.ts", offset: 3 }, "read", { path: "src/a.ts" }],
    ["edit", { path: "src/a.ts", edits: [] }, "edit", { path: "src/a.ts" }],
    ["write", { path: "notes.md", content: "PRIVATE" }, "edit", { path: "notes.md" }],
    ["grep", { pattern: "TODO", path: "src" }, "search", { pattern: "TODO", path: "src" }],
    ["find", { pattern: "*.ts" }, "search", { pattern: "*.ts" }],
    ["ls", {}, "read", {}],
    ["codemode", { command: "rm -rf /" }, "other", {}],
  ] as const)("%s maps to its kind and operation", (tool, args, kind, operation) => {
    expect(piToolKind(tool)).toBe(kind);
    expect(piToolOperation(tool, args)).toEqual(operation);
  });

  test("an inherited key never resolves to a tool kind", () => {
    expect(piToolKind("constructor")).toBe("other");
  });

  test("bounds operation fields without splitting a surrogate pair", () => {
    const command = `${"a".repeat(1023)}\u{1F600}`;

    expect(piToolOperation("bash", { command }).command).toBe("a".repeat(1023));
  });
});

describe("Pi context usage", () => {
  const finished = (usage: { input: number; cacheRead: number; cacheWrite: number }): PiRecord => ({
    type: "message_end",
    message: { role: "assistant", provider: "p", model: "m", stopReason: "stop", usage },
  });

  const windowOf = (provider: string, model: string) =>
    `${provider}/${model}` === "p/m" ? 200_000 : undefined;

  test("counts cached input against the window of the model that answered", () => {
    expect(
      piContextUsage(finished({ input: 1_000, cacheRead: 70_000, cacheWrite: 5_000 }), windowOf),
    ).toEqual({ usage: { usedTokens: 76_000, contextWindow: 200_000 } });
  });

  test("an unknown window measures nothing to show", () => {
    expect(
      piContextUsage(finished({ input: 10, cacheRead: 0, cacheWrite: 0 }), () => undefined),
    ).toEqual({ usage: null });
  });

  test("a request without usage keeps the last measure, and a compaction drops it", () => {
    expect(
      piContextUsage(finished({ input: 0, cacheRead: 0, cacheWrite: 0 }), windowOf),
    ).toBeUndefined();

    const compaction = { type: "compaction_end", reason: "threshold", willRetry: false };

    expect(
      piContextUsage({ ...compaction, result: undefined, aborted: true }, windowOf),
    ).toBeUndefined();

    expect(
      piContextUsage({ ...compaction, result: { summary: "So far" }, aborted: false }, windowOf),
    ).toEqual({ usage: null });
  });
});

test("a finished message with malformed usage still settles its turn", () => {
  const record: PiRecord = {
    type: "message_end",
    message: {
      role: "assistant",
      stopReason: "error",
      errorMessage: "Closed.",
      usage: { input: "?" },
    },
  };

  expect(piContextUsage(record, () => 200_000)).toBeUndefined();
  expect(replay([record, settled()]).outcome).toEqual(
    Option.some(PiTurnOutcome.Failed({ error: new Error("Closed.") })),
  );
});

describe("Pi record mapper", () => {
  test("keeps the native tool call id across pending, running and failed", () => {
    const { events } = replay([
      toolCallStart({ id: "toolu_1", name: "read" }),
      toolCallEnd("toolu_1", "read"),
      toolStart("toolu_1", "read", { path: "/etc/hosts" }),
      toolEnd("toolu_1", "read", true),
      toolEnd("toolu_1", "read", false),
    ]);

    expect(
      events.map((event) => event.type === "tool.updated" && [event.activity.status, event.kind]),
    ).toEqual([
      ["pending", "read"],
      ["running", "read"],
      ["failed", "read"],
    ]);
  });

  test("a call the provider names only when it ends still goes pending first", () => {
    const { events } = replay([
      toolCallStart({}),
      toolCallEnd("toolu_2", "bash"),
      toolStart("toolu_2", "bash", { command: "ls" }),
      toolEnd("toolu_2", "bash"),
    ]);

    expect(statuses(events)).toEqual([
      ["toolu_2", "pending"],
      ["toolu_2", "running"],
      ["toolu_2", "completed"],
    ]);
  });

  test("a nested tool execution without a streamed call still starts running", () => {
    const { events } = replay([
      toolStart("inner", "grep", { pattern: "x", parentToolCallId: "outer" }),
    ]);

    expect(events).toEqual([
      {
        type: "tool.updated",
        kind: "search",
        activity: {
          callId: "inner",
          toolName: "grep",
          status: "running",
          operation: { pattern: "x" },
          input: JSON.stringify({ pattern: "x", parentToolCallId: "outer" }, null, 2),
        },
      },
    ]);
  });

  test("a finished tool carries what the agent sent it and the text it returned", () => {
    const { events } = replay([
      toolStart("toolu_9", "bash", { command: "echo hi" }),
      {
        type: "tool_execution_end",
        toolCallId: "toolu_9",
        toolName: "bash",
        result: {
          content: [
            { type: "text", text: "hi" },
            { type: "image", data: "", mimeType: "image/png" },
            { type: "text", text: "done" },
          ],
        },
        isError: false,
      },
    ]);

    const finished = events.at(-1);

    expect(finished?.type === "tool.updated" && finished.activity).toEqual({
      callId: "toolu_9",
      toolName: "bash",
      status: "completed",
      operation: { command: "echo hi" },
      input: JSON.stringify({ command: "echo hi" }, null, 2),
      output: "hi\ndone",
    });
  });

  test("a tool the user stopped stays unresolved, while one that finished keeps its result", () => {
    const running = replay([
      toolStart("toolu_3", "bash", { command: "sleep 3600" }),
      toolStart("toolu_4", "bash", { command: "true" }),
    ]).state;

    const { events, outcome } = replay(
      [toolEnd("toolu_4", "bash"), toolEnd("toolu_3", "bash", true), settled(true)],
      interruptPiTurn(running),
    );

    expect(statuses(events)).toEqual([["toolu_4", "completed"]]);
    expect(outcome).toEqual(Option.some(PiTurnOutcome.Interrupted()));
  });

  test("separates text of successive assistant messages, not of one message", () => {
    const { events } = replay([
      assistantStart(),
      textDelta("One"),
      textDelta(" two."),
      assistantEnd("toolUse"),
      assistantStart(),
      assistantEnd("toolUse"),
      assistantStart(),
      thinkingDelta("Hmm."),
      textDelta("Three."),
    ]);

    expect(events).toEqual([
      { type: "message.delta", text: "One" },
      { type: "message.delta", text: " two." },
      { type: "reasoning.delta", text: "Hmm." },
      { type: "message.delta", text: "\n\n" },
      { type: "message.delta", text: "Three." },
    ]);
  });

  test.each([
    ["completed", [assistantEnd("stop"), settled()], PiTurnOutcome.Completed()],
    ["aborted flag", [assistantEnd("stop"), settled(true)], PiTurnOutcome.Interrupted()],
    ["aborted message", [assistantEnd("aborted"), settled()], PiTurnOutcome.Interrupted()],
    [
      "error message",
      [assistantEnd("error", "overloaded"), settled()],
      PiTurnOutcome.Failed({ error: new Error("overloaded") }),
    ],
    [
      "error without text",
      [assistantEnd("error"), settled()],
      PiTurnOutcome.Failed({ error: new Error("Pi could not complete this turn.") }),
    ],
    [
      "retries exhausted",
      [{ type: "auto_retry_end", success: false, attempt: 3, finalError: "529" }, settled()],
      PiTurnOutcome.Failed({ error: new Error("529") }),
    ],
  ] as const)("agent_settled after %s", (_name, records, expected) => {
    const { outcome, state } = replay(records);

    expect(outcome).toEqual(Option.some(expected));
    expect(state.active).toBe(false);
  });

  test.each([
    [stallMessage(60_000), true],
    ["Request timed out.", true],
    ["Connection error.", true],
    ["fetch failed", true],
    ["read ECONNRESET", true],
    ["getaddrinfo ENOTFOUND api.example.invalid", true],
    ["terminated", true],
    ["529 overloaded", false],
    ["429 Too many requests", false],
    ["OAuth token refresh failed: invalid_grant (HTTP 401).", false],
    ["Your account was terminated.", false],
  ])("a turn that failed with %p lost its connection: %p", (message, lost) => {
    const { outcome } = replay([assistantEnd("error", message), settled()]);
    const failed = Option.getOrUndefined(outcome);

    expect(PiTurnOutcome.$is("Failed")(failed) && failed.error.message).toBe(message);
    expect(
      PiTurnOutcome.$is("Failed")(failed) && failed.error instanceof EngineConnectionLost,
    ).toBe(lost);
  });

  test("agent_end alone does not end the turn, since Pi may still retry or follow up", () => {
    expect(replay([{ type: "agent_end", messages: [], willRetry: true }]).outcome).toEqual(
      Option.none(),
    );
  });

  test("records the assistant model for usage labels across turns", () => {
    const { state } = replay([assistantEnd("stop"), settled()]);

    expect(beginPiTurn(state).model).toEqual(Option.some("faux/m1"));
  });

  test("ignores session events outside a Chef turn", () => {
    const { events, outcome } = replay(
      [
        textDelta("Stray."),
        toolCallStart({ id: "late", name: "bash" }),
        { type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 10, errorMessage: "x" },
        settled(),
      ],
      idlePiState,
    );

    expect(events).toEqual([]);
    expect(outcome).toEqual(Option.none());
  });

  test("surfaces retries as notices", () => {
    const { events } = replay([
      { type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 2000, errorMessage: "529" },
    ]);

    expect(events).toEqual([
      {
        type: "notice",
        level: "info",
        text: "Pi is retrying after a provider error (attempt 1 of 3): 529",
      },
    ]);
  });

  test("tolerates unknown records and malformed known ones", () => {
    expect(
      replay([
        { type: "compaction_start", reason: "threshold" },
        { type: "message_update", assistantMessageEvent: { type: "text_delta" } },
        {
          type: "message_update",
          assistantMessageEvent: {
            type: "toolcall_start",
            contentIndex: 4,
            partial: { content: [] },
          },
        },
        { type: "tool_execution_start", toolCallId: 7 },
      ]).events,
    ).toEqual([]);
  });
});

describe("Pi usage, models and options", () => {
  test("session stats become one cumulative report keyed by the Pi session", () => {
    expect(
      piUsage(
        {
          sessionId: "s-1",
          tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 },
          cost: 0.5,
        },
        { model: "openai/gpt-5", complete: true, durationMs: 1200 },
      ),
    ).toEqual({
      type: "usage.reported",
      sessionId: "s-1",
      cumulative: true,
      report: {
        complete: true,
        costUsd: 0.5,
        durationMs: 1200,
        apiDurationMs: null,
        models: [
          {
            model: "openai/gpt-5",
            costUsd: 0.5,
            inputTokens: 10,
            outputTokens: 5,
            cacheReadTokens: 2,
            cacheWriteTokens: 1,
          },
        ],
      },
    });
  });

  test("usage Pi can't count stays unknown instead of negative or infinite", () => {
    const usage = piUsage(
      {
        sessionId: "s-2",
        tokens: { input: -1, output: Number.POSITIVE_INFINITY, cacheRead: 0, cacheWrite: 0 },
        cost: Number.NaN,
      },
      { model: "faux/m1", complete: false, durationMs: 5 },
    );

    expect(usage.type === "usage.reported" && usage.report.costUsd).toBeNull();
    expect(usage.type === "usage.reported" && usage.report.models[0]).toMatchObject({
      costUsd: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: 0,
    });
  });

  function model(
    provider: string,
    definition: FauxModelDefinition,
    thinkingLevelMap?: ThinkingLevelMap,
  ): PiModel {
    const built: PiModel = fauxProvider({ provider, models: [definition] }).getModel();

    if (thinkingLevelMap) built.thinkingLevelMap = thinkingLevelMap;

    return built;
  }

  test.each([
    ["a reasoning model", true, undefined, ["off", "minimal", "low", "medium", "high"]],
    [
      "a model mapping max and dropping off",
      true,
      { max: "max", off: null },
      ["minimal", "low", "medium", "high", "max"],
    ],
    [
      "a model mapping xhigh and refusing low",
      true,
      { xhigh: "xhigh", low: null },
      ["off", "minimal", "medium", "high", "xhigh"],
    ],
    ["a model without reasoning", false, undefined, []],
  ] as const)(
    "%s advertises Pi's thinking levels as effort levels",
    (_name, reasoning, thinkingLevelMap, levels) => {
      const mapped = piAgentModel(model("p", { id: "r", reasoning }, thinkingLevelMap));

      expect(mapped?.effortLevels).toEqual([...levels]);
      expect(mapped?.reasoning).toBe(levels.length > 0);
    },
  );

  test("models are addressed as provider/id with the provider as their description", () => {
    expect(piAgentModel(model("openrouter", { id: "kimi", name: "Kimi" }))).toEqual({
      id: "openrouter/kimi",
      name: "Kimi",
      description: "openrouter",
      reasoning: false,
      effortLevels: [],
    });
  });

  test("model selections split provider and id on the first slash", () => {
    expect(piModelSelection("openrouter/moonshot/kimi")).toEqual(
      Option.some({ provider: "openrouter", modelId: "moonshot/kimi" }),
    );

    expect(piModelSelection("sonnet")).toEqual(Option.none());
    expect(piModelSelection("anthropic/")).toEqual(Option.none());
    expect(piModelSelection("/kimi")).toEqual(Option.none());
  });
});
