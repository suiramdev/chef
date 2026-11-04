/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

import { modelCatalog } from "../src/engines/opencode/OpenCodeAccounts";
import { parseSse } from "../src/engines/opencode/OpenCodeClient";
import {
  approvalRequest,
  beginOpenCodeTurn,
  initialOpenCodeTurn,
  mapOpenCodeEvent,
  sessionUsage,
  toolKind,
  toolOperation,
  type OpenCodeOutput,
} from "../src/engines/opencode/OpenCodeEvents";
import {
  decodeOpenCodeEvent,
  supportsOpenCodeVersion,
  type OpenCodeEvent,
  type OpenCodeMessage,
} from "../src/engines/opencode/OpenCodeProtocol";
import { announcedUrl, serverKey } from "../src/engines/opencode/OpenCodeServer";
import { permissionRules, promptModel } from "../src/engines/opencode/OpenCodeSession";
import type { Json } from "./fake-opencode";

type Fields = { readonly [key: string]: Json };

const event = (type: string, properties: Fields): OpenCodeEvent => {
  const decoded = decodeOpenCodeEvent(JSON.stringify({ id: "evt_1", type, properties }));

  if (decoded.kind !== "event") throw new Error(`${type} did not decode: ${decoded.kind}`);

  return decoded.event;
};

const running = (sessionID = "ses_1") => {
  const state = initialOpenCodeTurn(sessionID);

  beginOpenCodeTurn(state);

  return state;
};

const replay = (events: ReadonlyArray<OpenCodeEvent>, state = running()): OpenCodeOutput[] =>
  events.flatMap((item) => mapOpenCodeEvent(state, item));

const assistant = (id: string, info: Fields = {}) =>
  event("message.updated", {
    sessionID: "ses_1",
    info: { id, sessionID: "ses_1", role: "assistant", ...info },
  });

const part = (fields: Fields) =>
  event("message.part.updated", {
    sessionID: "ses_1",
    part: { sessionID: "ses_1", messageID: "msg_a", ...fields },
  });

const busy = event("session.status", { sessionID: "ses_1", status: { type: "busy" } });
const idle = event("session.idle", { sessionID: "ses_1" });

describe("OpenCode 1.19.3 recorded transcript", () => {
  test("replays a real bash turn with a native permission into Chef events", async () => {
    const lines = (
      await readFile(new URL("./fixtures/opencode-1.19.3-bash-turn.jsonl", import.meta.url), "utf8")
    )
      .split("\n")
      .filter(Boolean);

    const decoded = lines.map(decodeOpenCodeEvent);
    const events = decoded.flatMap((item) => (item.kind === "event" ? [item.event] : []));
    const session = events.find((item) => item.type === "permission.asked");

    expect(decoded.filter((item) => item.kind === "invalid")).toEqual([]);
    expect(session?.type).toBe("permission.asked");

    const outputs = replay(
      events,
      running(session!.type === "permission.asked" ? session!.properties.sessionID : ""),
    );

    expect(outputs.map((output) => output.type)).toEqual([
      "tool.updated",
      "tool.updated",
      "permission.asked",
      "tool.updated",
      "message.delta",
      "turn.ended",
    ]);

    expect(
      outputs.flatMap((output) => (output.type === "tool.updated" ? [output.activity] : [])),
    ).toEqual([
      {
        callId: "call_01a15d8e763371bb80ecdbf2",
        toolName: "bash",
        status: "pending",
        operation: {},
      },
      {
        callId: "call_01a15d8e763371bb80ecdbf2",
        toolName: "bash",
        status: "running",
        operation: { command: "echo hello-chef" },
      },
      {
        callId: "call_01a15d8e763371bb80ecdbf2",
        toolName: "bash",
        status: "completed",
        operation: { command: "echo hello-chef" },
      },
    ]);

    expect(outputs.find((output) => output.type === "message.delta")).toEqual({
      type: "message.delta",
      text: "done",
    });

    expect(outputs.at(-1)).toEqual({
      type: "turn.ended",
      end: { status: "completed", structuredOutput: undefined },
    });
  });
});

describe("mapOpenCodeEvent", () => {
  test("streams deltas once and only emits the missing tail of a finished part", () => {
    expect(
      replay([
        event("message.updated", {
          sessionID: "ses_1",
          info: { id: "msg_u", sessionID: "ses_1", role: "user" },
        }),
        part({ id: "prt_u", messageID: "msg_u", type: "text", text: "the prompt" }),
        assistant("msg_a"),
        part({ id: "prt_r", type: "reasoning", text: "" }),
        event("message.part.delta", {
          sessionID: "ses_1",
          messageID: "msg_a",
          partID: "prt_r",
          field: "text",
          delta: "hmm",
        }),
        part({ id: "prt_t", type: "text", text: "" }),
        event("message.part.delta", {
          sessionID: "ses_1",
          messageID: "msg_a",
          partID: "prt_t",
          field: "text",
          delta: "Hel",
        }),
        part({ id: "prt_t", type: "text", text: "Hello" }),
        part({ id: "prt_t", type: "text", text: "Hello" }),
        part({ id: "prt_x", type: "text", text: "unstreamed" }),
      ]),
    ).toEqual([
      { type: "reasoning.delta", text: "hmm" },
      { type: "message.delta", text: "Hel" },
      { type: "message.delta", text: "lo" },
      { type: "message.delta", text: "unstreamed" },
    ]);
  });

  test("ignores other sessions", () => {
    expect(
      replay([
        event("message.part.updated", {
          sessionID: "ses_2",
          part: { id: "p", sessionID: "ses_2", messageID: "m", type: "text", text: "x" },
        }),
        event("session.idle", { sessionID: "ses_2" }),
        event("permission.asked", {
          id: "per_1",
          sessionID: "ses_2",
          permission: "bash",
          patterns: [],
          metadata: {},
          always: [],
        }),
      ]),
    ).toEqual([]);
  });

  test.each([
    {
      name: "an abort is interrupted",
      events: [
        busy,
        event("session.error", {
          sessionID: "ses_1",
          error: { name: "MessageAbortedError", data: { message: "Aborted" } },
        }),
        idle,
      ],
      end: { status: "interrupted", message: "OpenCode stopped this turn." },
    },
    {
      name: "a provider error fails",
      events: [
        busy,
        event("session.error", {
          sessionID: "ses_1",
          error: { name: "APIError", data: { message: "429" } },
        }),
        idle,
      ],
      end: { status: "failed", message: "429" },
    },
    {
      name: "an auth error explains how to sign in",
      events: [
        busy,
        event("session.error", {
          sessionID: "ses_1",
          error: { name: "ProviderAuthError", data: { providerID: "x", message: "no key" } },
        }),
        idle,
      ],
      end: {
        status: "failed",
        message:
          "OpenCode isn't signed in to this model's provider: no key Run `opencode auth login`, then try again.",
      },
    },
    {
      name: "a recovered error completes",
      events: [
        busy,
        event("session.error", {
          sessionID: "ses_1",
          error: { name: "ContextOverflowError", data: { message: "big" } },
        }),
        part({ id: "s", type: "step-start" }),
        idle,
      ],
      end: { status: "completed", structuredOutput: undefined },
    },
    {
      name: "a message error fails even without session.error",
      events: [
        busy,
        assistant("msg_a", {
          error: {
            name: "StructuredOutputError",
            data: { message: "Model did not produce structured output" },
          },
        }),
        idle,
      ],
      end: { status: "failed", message: "Model did not produce structured output" },
    },
    {
      name: "structured output completes with it",
      events: [busy, assistant("msg_a", { structured: { title: "T" } }), idle],
      end: { status: "completed", structuredOutput: { title: "T" } },
    },
    {
      name: "a rejected prompt ends before busy",
      events: [
        event("session.error", {
          sessionID: "ses_1",
          error: { name: "UnknownError", data: { message: "Model not found: x/y." } },
        }),
      ],
      end: { status: "failed", message: "Model not found: x/y." },
    },
  ])("$name", ({ events, end }) => {
    expect(replay(events).filter((output) => output.type === "turn.ended")).toEqual([
      { type: "turn.ended", end },
    ]);
  });

  test("ends a turn only once and reports retries as notices", () => {
    const state = running();

    expect(
      replay(
        [
          busy,
          event("session.status", {
            sessionID: "ses_1",
            status: { type: "retry", attempt: 2, message: "rate limited", next: 1 },
          }),
          idle,
          idle,
        ],
        state,
      ),
    ).toEqual([
      { type: "notice", level: "warning", text: "OpenCode is retrying (attempt 2): rate limited" },
      { type: "turn.ended", end: { status: "completed", structuredOutput: undefined } },
    ]);

    expect(state.running).toBe(false);
  });
});

describe("decodeOpenCodeEvent", () => {
  test("skips unknown types and rejects a known type that drifted", () => {
    expect(decodeOpenCodeEvent(JSON.stringify({ type: "plugin.added", properties: {} }))).toEqual({
      kind: "ignored",
      type: "plugin.added",
    });

    expect(
      decodeOpenCodeEvent(JSON.stringify({ type: "session.idle", properties: { session: "x" } })),
    ).toEqual({ kind: "invalid", type: "session.idle" });

    expect(decodeOpenCodeEvent("not json")).toEqual({ kind: "invalid", type: null });
  });
});

describe("parseSse", () => {
  test("joins data lines, skips comments and keeps a partial event for the next chunk", () => {
    const first = parseSse("", ': ping\n\ndata: {"a":\ndata: 1}\r\n\r\ndata: {"b"');

    expect(first).toEqual({ rest: 'data: {"b"', data: ['{"a":\n1}'] });
    expect(parseSse(first.rest, ":2}\n\n")).toEqual({ rest: "", data: ['{"b":2}'] });
  });
});

describe("tool and approval mapping", () => {
  test.each([
    ["bash", "execute", { command: "ls" }, { command: "ls" }],
    ["read", "read", { filePath: "/a" }, { path: "/a" }],
    ["edit", "edit", { filePath: "/a" }, { path: "/a" }],
    ["write", "edit", { filePath: "/a" }, { path: "/a" }],
    ["grep", "search", { pattern: "foo", path: "/src" }, { path: "/src", pattern: "foo" }],
    ["glob", "search", { pattern: "**/*.ts" }, { path: undefined, pattern: "**/*.ts" }],
    ["webfetch", "fetch", {}, {}],
    ["mission", "think", {}, {}],
    ["mcp_custom", "other", {}, {}],
  ] as const)("%s is %s", (tool, kind, input, operation) => {
    expect(toolKind(tool)).toBe(kind);
    expect(toolOperation(tool, input)).toEqual(operation);
  });

  test("clips long operations without splitting a surrogate pair", () => {
    const command = `${"a".repeat(1023)}\u{1F600}`;

    expect(toolOperation("bash", { command }).command).toBe("a".repeat(1023));
  });

  const permission = (fields: Fields) => {
    const decoded = event("permission.asked", {
      id: "per_1",
      sessionID: "ses_1",
      patterns: [],
      always: [],
      metadata: {},
      ...fields,
    });

    if (decoded.type !== "permission.asked") throw new Error("not a permission");

    return decoded.properties;
  };

  test.each([
    {
      name: "a command is rememberable",
      fields: {
        permission: "bash",
        patterns: ["git status"],
        metadata: { command: "git status" },
        tool: { messageID: "m", callID: "c" },
      },
      request: {
        toolName: "bash",
        input: { command: "git status" },
        callId: "c",
        action: { kind: "command", command: "git status" },
      },
    },
    {
      name: "a single-file edit is rememberable",
      fields: {
        permission: "edit",
        patterns: ["src/a.ts"],
        metadata: { filepath: "/repo/src/a.ts", diff: "-" },
      },
      request: {
        toolName: "edit",
        input: { file_path: "/repo/src/a.ts" },
        callId: undefined,
        action: { kind: "file-edit", path: "/repo/src/a.ts" },
      },
    },
    {
      name: "a multi-file patch always asks",
      fields: {
        permission: "edit",
        patterns: ["a", "b"],
        metadata: { filepath: "a, b", files: [] },
      },
      request: {
        toolName: "edit",
        input: { file_path: "a, b" },
        callId: undefined,
        action: undefined,
      },
    },
    {
      name: "an external directory always asks",
      fields: {
        permission: "external_directory",
        patterns: ["/etc/*"],
        metadata: { filepath: "/etc/hosts", parentDir: "/etc" },
      },
      request: {
        toolName: "external_directory",
        input: { file_path: "/etc/hosts" },
        callId: undefined,
        action: undefined,
      },
    },
    {
      name: "a fetch shows its url",
      fields: { permission: "webfetch", patterns: ["https://x"], metadata: { url: "https://x" } },
      request: {
        toolName: "webfetch",
        input: { url: "https://x" },
        callId: undefined,
        action: undefined,
      },
    },
  ])("$name", ({ fields, request }) => {
    expect(approvalRequest(permission(fields))).toEqual({
      ...request,
      input: JSON.stringify(request.input),
    });
  });
});

describe("sessionUsage", () => {
  test("sums assistant messages per model and counts reasoning as output", () => {
    const message = (id: string, model: string, cost: number, output: number): OpenCodeMessage => ({
      id,
      sessionID: "ses_1",
      role: "assistant",
      providerID: "opencode",
      modelID: model,
      cost,
      tokens: { input: 10, output, reasoning: 1, cache: { read: 2, write: 3 } },
    });

    expect(
      sessionUsage(
        [
          message("m1", "a", 0.5, 4),
          message("m2", "a", 0.25, 6),
          message("m3", "b", 1, 1),
          { id: "u", sessionID: "ses_1", role: "user" },
        ],
        { complete: true, durationMs: 42 },
      ),
    ).toEqual({
      complete: true,
      costUsd: 1.75,
      durationMs: 42,
      apiDurationMs: null,
      models: [
        {
          model: "opencode/a",
          costUsd: 0.75,
          inputTokens: 20,
          outputTokens: 12,
          cacheReadTokens: 4,
          cacheWriteTokens: 6,
        },
        {
          model: "opencode/b",
          costUsd: 1,
          inputTokens: 10,
          outputTokens: 2,
          cacheReadTokens: 2,
          cacheWriteTokens: 3,
        },
      ],
    });
  });
});

describe("version, server and session helpers", () => {
  test.each([
    ["1.19.0", true],
    ["1.19.3", true],
    ["v1.19.3", true],
    ["1.19.12", true],
    ["1.19.0-beta.1", false],
    ["1.20.0-beta.1", false],
    ["1.18.9", false],
    ["1.20.0", false],
    ["2.1.0", false],
    ["opencode", false],
  ] as const)("%s supported: %p", (version, supported) => {
    expect(supportsOpenCodeVersion(version)).toBe(supported);
  });

  test("accepts only a loopback announcement", () => {
    expect(announcedUrl("Warning\nopencode server listening on http://127.0.0.1:4096\n")).toBe(
      "http://127.0.0.1:4096",
    );

    expect(announcedUrl("opencode server listening on http://0.0.0.0:4096")).toBeNull();
    expect(announcedUrl("opencode server listening on http://192.168.1.2:4096")).toBeNull();
    expect(announcedUrl("starting")).toBeNull();
  });

  test("keys servers by binary, arguments and environment", () => {
    const base = {
      executable: "/bin/opencode",
      launchArguments: [],
      environment: { HOME: "/a", X: undefined },
    };

    expect(serverKey(base)).toBe(serverKey({ ...base, environment: { HOME: "/a" } }));
    expect(serverKey(base)).not.toBe(serverKey({ ...base, environment: { HOME: "/b" } }));
    expect(serverKey(base)).not.toBe(
      serverKey({ ...base, launchArguments: ["--log-level", "DEBUG"] }),
    );
  });

  test("splits provider/model ids", () => {
    expect(promptModel("openrouter/google/gemini")).toEqual({
      providerID: "openrouter",
      modelID: "google/gemini",
    });

    expect(promptModel("sonnet")).toBeNull();
    expect(promptModel(null)).toBeNull();
  });

  test("asks for commands and edits, allows extra directories and denies protected ones", () => {
    expect(
      permissionRules(
        {
          workspace: {
            cwd: "/w",
            additionalDirectories: ["/other"],
            protectedDirectories: ["/orig"],
          },
        },
        { kind: "thread" },
      ).slice(-2),
    ).toEqual([
      { permission: "external_directory", pattern: "/other/*", action: "allow" },
      { permission: "external_directory", pattern: "/orig/*", action: "deny" },
    ]);
  });

  test("lists connected, non-deprecated models and prefers the configured default", () => {
    const providers = {
      all: [
        {
          id: "p",
          name: "P",
          models: {
            a: { id: "a", name: "A" },
            old: { id: "old", name: "Old", status: "deprecated" },
            "bad id": { id: "bad id", name: "Bad" },
          },
        },
        { id: "q", name: "Q", models: { b: { id: "b", name: "B" } } },
      ],
      default: { p: "a", q: "b" },
      connected: ["p"],
    };

    expect(modelCatalog(providers, undefined)).toEqual({
      models: [
        {
          id: "p/a",
          name: "A",
          description: "P",
          fastMode: false,
          reasoning: false,
          effortLevels: [],
        },
      ],
      defaultModel: "p/a",
    });

    expect(modelCatalog(providers, "q/b").defaultModel).toBe("p/a");
  });
});
