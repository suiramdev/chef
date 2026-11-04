/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { Option } from "effect";

import {
  endOfMessages,
  initialTurnState,
  mapClaudeMessage,
  mapToolPermission,
  TurnOutcome,
  type ClaudeTurnState,
} from "../src/engines/claude/ClaudeMessages";
import type { EngineEvent } from "../src/engines/Engine";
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
  type WireInput,
  type WireMessage,
} from "./controlled-claude";

const cwd = "/workspace/pantry";
const sessionId = "session-1";

type Wire = WireMessage | { readonly type: "result"; readonly [key: string]: WireInput };

const sdk = (message: Wire): SDKMessage =>
  JSON.parse(JSON.stringify({ uuid: "uuid", session_id: sessionId, ...message }));

const init: Wire = { type: "system", subtype: "init", cwd, model: "controlled-cli", tools: [] };

const result = (overrides: { readonly [key: string]: WireInput } = {}): Wire => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "Controlled CLI turn finished.",
  duration_ms: 1500,
  duration_api_ms: 1200,
  num_turns: 1,
  total_cost_usd: 0.0125,
  usage: { input_tokens: 0, output_tokens: 0 },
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
  permission_denials: [],
  ...overrides,
});

const usage = (complete: boolean): EngineEvent => ({
  type: "usage.reported",
  report: {
    complete,
    costUsd: 0.0125,
    durationMs: 1500,
    apiDurationMs: 1200,
    models: [
      {
        model: "controlled-model",
        costUsd: 0.0125,
        inputTokens: 120,
        outputTokens: 45,
        cacheReadTokens: 30,
        cacheWriteTokens: 5,
      },
    ],
  },
  sessionId,
});

const ready: EngineEvent = {
  type: "session.ready",
  resumeToken: { engine: "claude-code", value: sessionId, cwd },
};

const tool = (
  callId: string,
  toolName: string,
  status: "pending" | "running" | "completed" | "failed",
  operation: { command?: string; path?: string; pattern?: string } = {},
): EngineEvent => ({ type: "tool.updated", activity: { callId, toolName, status, operation } });

const delta = (value: string): EngineEvent => ({ type: "message.delta", text: value });
const reasoning = (value: string): EngineEvent => ({ type: "reasoning.delta", text: value });
const blockStop = (index: number) => stream({ type: "content_block_stop", index });

function replay(
  messages: readonly Wire[],
  state: ClaudeTurnState = initialTurnState({ cwd, resume: null }),
) {
  const events: EngineEvent[] = [];
  const outcomes: Array<{ readonly at: number; readonly outcome: TurnOutcome }> = [];

  messages.forEach((message, at) => {
    const mapped = mapClaudeMessage(state, sdk(message));

    state = mapped.state;
    events.push(...mapped.events);

    if (Option.isSome(mapped.outcome)) outcomes.push({ at, outcome: mapped.outcome.value });
  });

  return { events, outcomes, state };
}

const backgroundCall = {
  type: "tool_use",
  id: "call-background",
  name: "Bash",
  input: { command: "sleep 20 && echo BG_DONE", run_in_background: true },
} as const;

const backgroundStarts: readonly Wire[] = [
  startMessage("msg-start"),
  assistant("msg-start", [backgroundCall]),
  {
    type: "system",
    subtype: "background_missions_changed",
    missions: [
      { mission_id: "mission-1", mission_type: "local_bash", description: "Sleep then echo" },
    ],
  },
  {
    type: "system",
    subtype: "mission_started",
    mission_id: "mission-1",
    tool_use_id: "call-background",
    description: "Sleep then echo",
    mission_type: "local_bash",
    is_backgrounded: true,
  },
  toolResult("call-background"),
  text("started"),
];

const backgroundSettles: readonly Wire[] = [
  {
    type: "system",
    subtype: "mission_notification",
    mission_id: "mission-1",
    tool_use_id: "call-background",
    status: "completed",
    output_file: "/tmp/mission-1.output",
    summary: "Background command completed (exit code 0)",
  },
  { type: "system", subtype: "background_missions_changed", missions: [] },
];

const backgroundCommand = { command: "sleep 20 && echo BG_DONE" };

const rows: ReadonlyArray<{
  readonly name: string;
  readonly messages: readonly Wire[];
  readonly events: readonly EngineEvent[];
  readonly outcomes: ReadonlyArray<{ readonly at: number; readonly outcome: TurnOutcome }>;
}> = [
  {
    name: "golden pantry turn: streamed text, thinking, tool lifecycle, child messages and usage",
    messages: [
      init,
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
      result(),
    ],
    events: [
      ready,
      reasoning("Weighing the pantry layout."),
      delta("Checking "),
      delta("the pantry."),
      tool("tool-bash", "Bash", "pending"),
      tool("tool-bash", "Bash", "running", { command: "ls -la" }),
      tool("tool-read", "Read", "pending"),
      tool("tool-read", "Read", "running", { path: "/workspace/pantry.md" }),
      tool("tool-bash", "Bash", "completed", { command: "ls -la" }),
      tool("tool-read", "Read", "failed", { path: "/workspace/pantry.md" }),
      tool("tool-grep", "Grep", "running"),
      tool("tool-grep", "Grep", "completed"),
      reasoning("Unstreamed reasoning."),
      delta("The flour is on the top shelf."),
      usage(true),
    ],
    outcomes: [{ at: 20, outcome: TurnOutcome.Completed({ structuredOutput: undefined }) }],
  },
  {
    name: "#132: a result with a live background mission waits for the follow-up turn's result",
    messages: [
      init,
      ...backgroundStarts,
      result(),
      ...backgroundSettles,
      startMessage("msg-follow-up"),
      text("BG_DONE"),
      result({ structured_output: { done: true } }),
    ],
    events: [
      ready,
      tool("call-background", "Bash", "running", backgroundCommand),
      delta("started"),
      usage(true),
      tool("call-background", "Bash", "completed", backgroundCommand),
      delta("\n\n"),
      delta("BG_DONE"),
      usage(true),
    ],
    outcomes: [{ at: 12, outcome: TurnOutcome.Completed({ structuredOutput: { done: true } }) }],
  },
  {
    name: "ambient background missions never hold the run open",
    messages: [
      {
        type: "system",
        subtype: "background_missions_changed",
        missions: [{ mission_id: "watch", ambient: true }],
      },
      result(),
    ],
    events: [usage(true)],
    outcomes: [{ at: 1, outcome: TurnOutcome.Completed({ structuredOutput: undefined }) }],
  },
  {
    name: "a failed background mission fails its call",
    messages: [...backgroundStarts, { ...backgroundSettles[0]!, status: "failed" }],
    events: [
      tool("call-background", "Bash", "running", backgroundCommand),
      delta("started"),
      tool("call-background", "Bash", "failed", backgroundCommand),
    ],
    outcomes: [],
  },
  {
    name: "an execution error ends the turn after reporting its usage",
    messages: [
      text("Starting the inventory."),
      result({
        subtype: "error_during_execution",
        is_error: true,
        errors: ["Controlled CLI lost the inventory."],
      }),
    ],
    events: [delta("Starting the inventory."), usage(false)],
    outcomes: [
      {
        at: 1,
        outcome: TurnOutcome.Failed({ error: new Error("Controlled CLI lost the inventory.") }),
      },
    ],
  },
  {
    name: "a successful result flagged as an error fails with its text",
    messages: [result({ is_error: true, result: "Credit balance is too low" })],
    events: [usage(false)],
    outcomes: [
      { at: 0, outcome: TurnOutcome.Failed({ error: new Error("Credit balance is too low") }) },
    ],
  },
  {
    name: "replayed and detached results never complete a call",
    messages: [
      assistant("msg-tools", [
        { type: "tool_use", id: "kept", name: "Read", input: { file_path: "/a" } },
      ]),
      { ...toolResult("kept"), isReplay: true },
      { ...toolResult("kept"), tool_use_result: { detachedToolCall: true } },
      toolResult("kept", false, "parent-call"),
      toolResult("kept"),
    ],
    events: [
      tool("kept", "Read", "running", { path: "/a" }),
      tool("kept", "Read", "completed", { path: "/a" }),
    ],
    outcomes: [],
  },
  {
    name: "a session id seen again is not announced twice",
    messages: [init, init],
    events: [ready],
    outcomes: [],
  },
];

describe("Claude SDK message mapper", () => {
  for (const row of rows)
    test(row.name, () => {
      const { events, outcomes } = replay(row.messages);

      expect(events).toEqual([...row.events]);
      expect(outcomes).toEqual([...row.outcomes]);
    });

  test("never mutates the state it is given", () => {
    const before = initialTurnState({ cwd, resume: null });
    const snapshot = structuredClone(before);

    replay([init, ...backgroundStarts, result()], before);

    expect(before).toEqual(snapshot);
  });

  test("falls back to the resumed session id for usage before init", () => {
    const { events } = replay(
      [result({ session_id: "" })],
      initialTurnState({ cwd, resume: "resumed" }),
    );

    expect(events).toEqual([{ ...usage(true), sessionId: "resumed" }]);
  });

  test("a permission request runs its tool unless a subagent asked", () => {
    const state = initialTurnState({ cwd, resume: null });
    const asked = mapToolPermission(state, {
      toolName: "Bash",
      input: { command: "npm test" },
      toolUseID: "asked",
    });

    const delegated = mapToolPermission(state, {
      toolName: "Bash",
      input: { command: "npm test" },
      toolUseID: "child",
      agentID: "agent-1",
    });

    expect(asked.events).toEqual([tool("asked", "Bash", "running", { command: "npm test" })]);
    expect(delegated.events).toEqual([]);
    expect(delegated.state).toBe(state);
  });

  test("the end of messages completes with the last result, or fails with stderr or the historic message", () => {
    const completed = replay([
      ...backgroundStarts,
      result({ structured_output: { title: "T" } }),
    ]).state;

    const fresh = initialTurnState({ cwd, resume: null });

    expect(endOfMessages(completed, "ignored")).toEqual(
      TurnOutcome.Completed({ structuredOutput: { title: "T" } }),
    );

    expect(endOfMessages(fresh, "  Not logged in · Please run /login\n")).toEqual(
      TurnOutcome.Failed({ error: new Error("Not logged in · Please run /login") }),
    );

    expect(endOfMessages(fresh, "")).toEqual(
      TurnOutcome.Failed({
        error: new Error(
          "Claude Code ended without completing this turn. Check authentication and try again.",
        ),
      }),
    );
  });
});
