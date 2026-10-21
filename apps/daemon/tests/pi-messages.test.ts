/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { Option } from "effect";

import type { EngineEvent, OpenSessionInput } from "../src/engines/Engine";
import {
  beginPiTurn,
  idlePiState,
  mapPiRecord,
  piToolKind,
  piToolOperation,
  piUsage,
  PiTurnOutcome,
  type PiRecord,
  type PiTurnState,
} from "../src/engines/pi/PiMessages";
import { piModels, supportedPiVersion } from "../src/engines/pi/PiProbe";
import { piLaunchArguments, piModelSelection, refusePiOptions } from "../src/engines/pi/PiSession";
import {
  assistantEnd,
  assistantStart,
  textDelta,
  thinkingDelta,
  toolCall,
  toolEnd,
  toolStart,
  type PiStep,
} from "./controlled-pi";

const record = (step: PiStep): PiRecord => JSON.parse(JSON.stringify(step));

function replay(steps: ReadonlyArray<PiStep>, state: PiTurnState = beginPiTurn(idlePiState)) {
  const events: EngineEvent[] = [];
  const replies: unknown[] = [];
  let outcome = Option.none<PiTurnOutcome>();

  for (const step of steps) {
    const mapped = mapPiRecord(state, record(step));

    state = mapped.state;
    events.push(...mapped.events);
    replies.push(...mapped.replies);

    if (Option.isSome(mapped.outcome)) outcome = mapped.outcome;
  }

  return { state, events, replies, outcome };
}

const settled = (aborted = false): PiStep => ({ type: "agent_settled", aborted });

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

describe("Pi record mapper", () => {
  test("keeps the native tool call id across pending, running and failed", () => {
    const { events } = replay([
      toolCall("toolu_1", "read"),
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
        },
      },
    ]);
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
  ] as const)("agent_settled after %s", (_name, steps, expected) => {
    const { outcome, state } = replay(steps);

    expect(outcome).toEqual(Option.some(expected));
    expect(state.active).toBe(false);
  });

  test("agent_end alone does not end the turn, since Pi may still retry or follow up", () => {
    expect(replay([{ type: "agent_end", messages: [], willRetry: true }]).outcome).toEqual(
      Option.none(),
    );
  });

  test("records the assistant model for usage labels across turns", () => {
    const { state } = replay([assistantEnd("stop"), settled()]);

    expect(beginPiTurn(state).model).toEqual(Option.some("controlled/model"));
  });

  test("ignores session events outside a Chef turn but still cancels extension dialogs", () => {
    const { events, replies } = replay(
      [
        textDelta("Stray."),
        { type: "extension_ui_request", id: "d", method: "select", title: "Pick", options: [] },
        { type: "extension_ui_request", id: "n", method: "notify", message: "Hi." },
      ],
      idlePiState,
    );

    expect(events).toEqual([]);
    expect(replies).toEqual([{ type: "extension_ui_response", id: "d", cancelled: true }]);
  });

  test.each(["select", "confirm", "input", "editor"])("cancels the %s dialog", (method) => {
    expect(
      replay([{ type: "extension_ui_request", id: "x", method, title: "Question" }]).replies,
    ).toEqual([{ type: "extension_ui_response", id: "x", cancelled: true }]);
  });

  test("surfaces retries and extension failures as notices", () => {
    const { events } = replay([
      { type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 2000, errorMessage: "529" },
      { type: "extension_error", extensionPath: "/x.ts", event: "tool_call", error: "boom" },
    ]);

    expect(events).toEqual([
      {
        type: "notice",
        level: "info",
        text: "Pi is retrying after a provider error (attempt 1 of 3): 529",
      },
      { type: "notice", level: "warning", text: "A Pi extension failed: boom" },
    ]);
  });

  test("tolerates unknown records and malformed known ones", () => {
    expect(
      replay([
        { type: "compaction_start", reason: "threshold" },
        { type: "message_update", assistantMessageEvent: { type: "text_delta" } },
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
        { model: "anthropic/claude", complete: true, durationMs: 1200 },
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
            model: "anthropic/claude",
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

  test("models advertise Pi's thinking levels as effort levels", () => {
    expect(
      piModels({
        models: [
          { id: "r", provider: "p", reasoning: true },
          {
            id: "max",
            provider: "p",
            reasoning: true,
            thinkingLevelMap: { max: "max", off: null },
          },
        ],
      }).map((model) => model.effortLevels),
    ).toEqual([
      ["off", "minimal", "low", "medium", "high"],
      ["minimal", "low", "medium", "high", "max"],
    ]);
  });

  test.each([
    ["1.3.0", true],
    ["pi 1.12.4", true],
    ["1.2.9", false],
    ["2.0.0", false],
    ["unknown", false],
  ] as const)("version %s supported: %s", (version, supported) => {
    expect(supportedPiVersion(version)).toBe(supported);
  });

  test("models are addressed as provider/model, splitting on the first slash", () => {
    expect(piModelSelection("openrouter/anthropic/claude")).toEqual(
      Option.some({ provider: "openrouter", modelId: "anthropic/claude" }),
    );

    expect(piModelSelection("sonnet")).toEqual(Option.none());
    expect(piModelSelection("anthropic/")).toEqual(Option.none());
  });

  test("an open needs auto approval explicitly; a later change only refuses ask", () => {
    expect(Option.isSome(refusePiOptions({}, true))).toBe(true);
    expect(Option.isNone(refusePiOptions({}, false))).toBe(true);
    expect(Option.isNone(refusePiOptions({ approvalMode: "auto" }, true))).toBe(true);
  });

  test("launch arguments distrust the workspace and map tool restrictions", () => {
    const input: OpenSessionInput = {
      executable: "pi",
      environment: {},
      launchArguments: ["--offline"],
      workspace: { cwd: "/workspace", additionalDirectories: [] },
      options: { model: null, effort: null, fastMode: false, autoCompactWindow: null },
      resume: Option.none(),
      systemPrompt: "Be brief.",
      tools: [],
    };

    expect(piLaunchArguments(input)).toEqual([
      "--no-approve",
      "--system-prompt",
      "Be brief.",
      "--no-tools",
      "--offline",
    ]);

    expect(piLaunchArguments({ ...input, tools: ["read", "grep"] })).toContain("read,grep");
  });
});
