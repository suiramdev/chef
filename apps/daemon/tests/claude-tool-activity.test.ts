/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ToolActivity } from "@chef/domain";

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
  withControlledClaude,
  type WireContent,
  type WireInput,
  type WireMessage,
} from "./controlled-claude";

const use = (id: string, name: string, input: WireInput) =>
  ({
    type: "tool_use",
    id,
    name,
    input,
  }) satisfies WireContent;

function recorder() {
  const activities: ToolActivity[] = [];
  const checkpoints = new Map<string, ToolActivity[]>();
  const texts: string[] = [];

  return {
    activities,
    checkpoints,
    texts,
    onToolActivity: async (activity: ToolActivity) => {
      activities.push(structuredClone(activity));
    },
    onText: async (value: string) => {
      texts.push(value);
      checkpoints.set(value, structuredClone(activities));
    },
  };
}

describe("Claude tool activity through the official SDK and controlled CLI", () => {
  test("reveals only complete fragmented input, never completes at block stop, and reconciles tools despite streamed text", async () => {
    const observed = recorder();
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            startMessage("msg-fragments"),
            toolStart("call-search", "Grep", 1),
            text("started"),
            toolInput('{"pattern":"need', 1),
            text("fragment"),
            toolInput(
              'le","path":"/workspace","output_mode":"content","private":"PRIVATE_INPUT"}',
              1,
            ),
            text("object"),
            stream({ type: "content_block_stop", index: 1 }),
            text("stopped"),
            assistant("msg-fragments", [
              { type: "text", text: "startedfragmentobjectstopped" },
              use("call-search", "Grep", {
                pattern: "needle",
                path: "/workspace",
                private: "PRIVATE_INPUT",
              }),
              use("call-read", "Read", {
                file_path: "/workspace/answer.ts",
                content: "PRIVATE_READ",
              }),
            ]),
            text("reconciled"),
            toolResult("call-search"),
            toolResult("call-read"),
          ],
        },
        observed,
      );
    });

    const pending: ToolActivity = {
      callId: "call-search",
      toolName: "Grep",
      status: "pending",
      operation: {},
    };

    const running: ToolActivity = {
      ...pending,
      status: "running",
      operation: { pattern: "needle", path: "/workspace" },
    };

    const read: ToolActivity = {
      callId: "call-read",
      toolName: "Read",
      status: "running",
      operation: { path: "/workspace/answer.ts" },
    };

    expect(observed.checkpoints.get("started")).toEqual([pending]);
    expect(observed.checkpoints.get("fragment")).toEqual([pending]);
    expect(observed.checkpoints.get("object")).toEqual([pending, running]);
    expect(observed.checkpoints.get("stopped")).toEqual([pending, running]);
    expect(observed.checkpoints.get("reconciled")).toEqual([pending, running, read]);
    expect(observed.activities).toEqual([
      pending,
      running,
      read,
      { ...running, status: "completed" },
      { ...read, status: "completed" },
    ]);

    expect(observed.texts).toEqual(["started", "fragment", "object", "stopped", "reconciled"]);
  });

  test("matches success and error results by exact call id and never resurrects finished calls", async () => {
    const observed = recorder();
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            startMessage("msg-results"),
            assistant("msg-results", [
              use("call-1", "Bash", { command: "printf one" }),
              use("call-10", "Bash", { command: "printf ten" }),
            ]),
            toolResult("unseen-call"),
            toolResult("call-10", true),
            text("failed-second"),
            toolResult("call-1"),
            toolResult("call-1"),
            progress("call-1", "Bash"),
            progress("call-10", "Bash"),
            assistant("msg-results", [use("call-1", "Bash", { command: "WRONG LATE INPUT" })]),
          ],
        },
        observed,
      );
    });

    const first: ToolActivity = {
      callId: "call-1",
      toolName: "Bash",
      status: "running",
      operation: { command: "printf one" },
    };

    const second: ToolActivity = {
      callId: "call-10",
      toolName: "Bash",
      status: "running",
      operation: { command: "printf ten" },
    };

    expect(observed.checkpoints.get("failed-second")).toEqual([
      first,
      second,
      { ...second, status: "failed" },
    ]);

    expect(observed.activities).toEqual([
      first,
      second,
      { ...second, status: "failed" },
      { ...first, status: "completed" },
    ]);
  });

  test("keeps unfamiliar tool labels without private inputs and reports actual progress as running", async () => {
    const observed = recorder();
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            startMessage("msg-unknown"),
            toolStart("call-vendor", "mcp__vendor__inspect"),
            progress("call-vendor", "mcp__vendor__inspect"),
            assistant("msg-unknown", [
              use("call-vendor", "mcp__vendor__inspect", {
                command: "PRIVATE_COMMAND",
                path: "PRIVATE_PATH",
                pattern: "PRIVATE_PATTERN",
                token: "PRIVATE_TOKEN",
              }),
            ]),
            toolResult("call-vendor"),
          ],
        },
        observed,
      );
    });

    expect(observed.activities).toEqual([
      { callId: "call-vendor", toolName: "mcp__vendor__inspect", status: "pending", operation: {} },
      { callId: "call-vendor", toolName: "mcp__vendor__inspect", status: "running", operation: {} },
      {
        callId: "call-vendor",
        toolName: "mcp__vendor__inspect",
        status: "completed",
        operation: {},
      },
    ]);
  });

  test("excludes native child messages, replayed results, and detached results from primary completion", async () => {
    const observed = recorder();
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            startMessage("msg-parent"),
            assistant("msg-parent", [use("primary", "Read", { file_path: "/workspace/main.ts" })]),
            startMessage("msg-native", "native-parent"),
            toolStart("native", "Write", 0, "native-parent"),
            toolInput(
              '{"file_path":"/private/native.ts","content":"PRIVATE_NATIVE"}',
              0,
              "native-parent",
            ),
            stream({ type: "content_block_stop", index: 0 }, "native-parent"),
            stream(
              {
                type: "content_block_delta",
                index: 2,
                delta: { type: "text_delta", text: "PRIVATE_CHILD_TEXT" },
              },
              "native-parent",
            ),
            assistant(
              "msg-native",
              [use("native", "Write", { file_path: "/private/native.ts" })],
              "native-parent",
            ),
            progress("native", "Write", "native-parent"),
            toolResult("native", false, "native-parent"),
            toolResult("primary", true, "native-parent"),
            { ...toolResult("primary", true), isReplay: true },
            { ...toolResult("primary"), tool_use_result: { detachedToolCall: true } },
            text("still-running"),
            toolResult("primary"),
          ],
        },
        observed,
      );
    });

    const primary: ToolActivity = {
      callId: "primary",
      toolName: "Read",
      status: "running",
      operation: { path: "/workspace/main.ts" },
    };

    expect(observed.checkpoints.get("still-running")).toEqual([primary]);
    expect(observed.activities).toEqual([primary, { ...primary, status: "completed" }]);
    expect(observed.texts).toEqual(["still-running"]);
  });

  test("bounds streamed private input while recovering safe final input and discarding excessive outputs", async () => {
    const observed = recorder();
    const input = {
      file_path: "/workspace/large.ts",
      content: "PRIVATE_WRITE_CONTENT".repeat(5000),
    };

    const json = JSON.stringify(input);
    const oversizedResult = {
      ...toolResult("large-write"),
      message: {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "large-write",
            content: "PRIVATE_OUTPUT".repeat(10000),
          },
        ],
      },
      tool_use_result: { content: "PRIVATE_STRUCTURED_OUTPUT".repeat(5000) },
    } satisfies WireMessage;

    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            startMessage("msg-large"),
            toolStart("large-write", "Write"),
            toolInput(json.slice(0, 40000)),
            toolInput(json.slice(40000)),
            stream({ type: "content_block_stop", index: 0 }),
            text("stream-overflow"),
            assistant("msg-large", [use("large-write", "Write", input)]),
            oversizedResult,
            assistant("msg-bounds", [
              use("long-command", "Bash", {
                command: "c".repeat(1200),
                description: "PRIVATE_DESCRIPTION",
              }),
              use("long-edit", "Edit", {
                file_path: "p".repeat(1200),
                old_string: "PRIVATE_OLD",
                new_string: "PRIVATE_NEW",
              }),
              use("long-search", "Glob", {
                path: "d".repeat(1200),
                pattern: "g".repeat(600),
                content: "PRIVATE_MATCH",
              }),
            ]),
          ],
        },
        observed,
      );
    });

    const pending: ToolActivity = {
      callId: "large-write",
      toolName: "Write",
      status: "pending",
      operation: {},
    };

    const running: ToolActivity = {
      ...pending,
      status: "running",
      operation: { path: "/workspace/large.ts" },
    };

    expect(observed.checkpoints.get("stream-overflow")).toEqual([pending]);
    expect(observed.activities).toEqual([
      pending,
      running,
      { ...running, status: "completed" },
      {
        callId: "long-command",
        toolName: "Bash",
        status: "running",
        operation: { command: "c".repeat(1024) },
      },
      {
        callId: "long-edit",
        toolName: "Edit",
        status: "running",
        operation: { path: "p".repeat(1024) },
      },
      {
        callId: "long-search",
        toolName: "Glob",
        status: "running",
        operation: { path: "d".repeat(1024), pattern: "g".repeat(512) },
      },
    ]);

    expect(observed.texts).toEqual(["stream-overflow"]);
  });

  for (const row of [
    { name: "ASCII exactly 64 KiB", bytes: 65536, character: "a", allowed: true },
    { name: "ASCII one byte over 64 KiB", bytes: 65537, character: "a", allowed: false },
    { name: "multibyte UTF-8 over 64 KiB", bytes: 65537, character: "私", allowed: false },
  ]) {
    test(`bounds streamed accumulation in bytes: ${row.name}`, async () => {
      const observed = recorder();
      const input = { file_path: "/workspace/bounded.ts", content: "" };
      const overhead = Buffer.byteLength(JSON.stringify(input), "utf8");
      input.content = row.character.repeat(
        Math.ceil((row.bytes - overhead) / Buffer.byteLength(row.character, "utf8")),
      );

      const json = JSON.stringify(input);
      await withControlledClaude(async (run) => {
        await run(
          {
            steps: [
              startMessage("msg-byte-boundary"),
              toolStart("byte-boundary", "Write"),
              toolInput(json.slice(0, 20000)),
              toolInput(json.slice(20000)),
              stream({ type: "content_block_stop", index: 0 }),
              text("byte-boundary"),
              assistant("msg-byte-boundary", [use("byte-boundary", "Write", input)]),
              toolResult("byte-boundary"),
            ],
          },
          observed,
        );
      });

      const pending: ToolActivity = {
        callId: "byte-boundary",
        toolName: "Write",
        status: "pending",
        operation: {},
      };

      const running: ToolActivity = {
        ...pending,
        status: "running",
        operation: { path: "/workspace/bounded.ts" },
      };

      expect(observed.checkpoints.get("byte-boundary")).toEqual(
        row.allowed ? [pending, running] : [pending],
      );

      expect(observed.activities).toEqual([pending, running, { ...running, status: "completed" }]);
    });
  }

  test("excludes every non-null parent marker, including an empty string", async () => {
    const observed = recorder();
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            startMessage("msg-empty-parent", ""),
            toolStart("empty-parent", "Bash", 0, ""),
            toolInput('{"command":"PRIVATE_EMPTY_PARENT"}', 0, ""),
            stream({ type: "content_block_stop", index: 0 }, ""),
            assistant(
              "msg-empty-parent",
              [use("empty-parent", "Bash", { command: "PRIVATE_EMPTY_PARENT" })],
              "",
            ),
            progress("empty-parent", "Bash", ""),
            toolResult("empty-parent", false, ""),
            startMessage("msg-primary-progress"),
            progress("real-progress", "Read"),
          ],
        },
        observed,
      );
    });

    expect(observed.activities).toEqual([
      { callId: "real-progress", toolName: "Read", status: "running", operation: {} },
    ]);
  });

  test("truncates descriptive fields without splitting a surrogate pair", async () => {
    const observed = recorder();
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            assistant("msg-unicode", [
              use("unicode-command", "Bash", { command: "c".repeat(1023) + "\u{1F600}suffix" }),
              use("unicode-path", "Edit", {
                file_path: "p".repeat(1023) + "\u{1F600}suffix",
                old_string: "PRIVATE_OLD",
                new_string: "PRIVATE_NEW",
              }),
              use("unicode-pattern", "Grep", {
                path: "/workspace",
                pattern: "g".repeat(511) + "\u{1F600}suffix",
              }),
            ]),
          ],
        },
        observed,
      );
    });

    expect(observed.activities).toEqual([
      {
        callId: "unicode-command",
        toolName: "Bash",
        status: "running",
        operation: { command: "c".repeat(1023) },
      },
      {
        callId: "unicode-path",
        toolName: "Edit",
        status: "running",
        operation: { path: "p".repeat(1023) },
      },
      {
        callId: "unicode-pattern",
        toolName: "Grep",
        status: "running",
        operation: { path: "/workspace", pattern: "g".repeat(511) },
      },
    ]);
  });

  test("preserves maximum-length identities and drops oversized identities without truncation collisions", async () => {
    const observed = recorder();
    const callId = "i".repeat(256);
    const toolName = "n".repeat(256);
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            assistant("msg-identity", [
              use(callId, toolName, { command: "PRIVATE_UNKNOWN_INPUT" }),
              use(callId + "x", "Bash", { command: "PRIVATE_OVERSIZED_ID" }),
              use("oversized-label", toolName + "x", { content: "PRIVATE_OVERSIZED_NAME" }),
            ]),
            toolResult(callId + "x", true),
            toolResult("oversized-label"),
            toolResult(callId),
          ],
        },
        observed,
      );
    });

    expect(observed.activities).toEqual([
      { callId, toolName, status: "running", operation: {} },
      { callId, toolName, status: "completed", operation: {} },
    ]);
  });

  for (const row of [
    { name: "unfinished object", json: '{"file_path":"/private' },
    { name: "array instead of object", json: '[{"file_path":"/private/file.ts"}]' },
    { name: "scalar instead of object", json: '"PRIVATE_SCALAR"' },
  ]) {
    test(`does not report ${row.name} as a complete streamed operation`, async () => {
      const observed = recorder();
      await withControlledClaude(async (run) => {
        await run(
          {
            steps: [
              startMessage("msg-invalid-object"),
              toolStart("invalid-object", "Read"),
              toolInput(row.json),
              stream({ type: "content_block_stop", index: 0 }),
              text("invalid-object"),
              assistant("msg-invalid-object", [
                use("invalid-object", "Read", { file_path: "/workspace/recovered.ts" }),
              ]),
              toolResult("invalid-object"),
            ],
          },
          observed,
        );
      });

      const pending: ToolActivity = {
        callId: "invalid-object",
        toolName: "Read",
        status: "pending",
        operation: {},
      };

      const running: ToolActivity = {
        ...pending,
        status: "running",
        operation: { path: "/workspace/recovered.ts" },
      };

      expect(observed.checkpoints.get("invalid-object")).toEqual([pending]);
      expect(observed.activities).toEqual([pending, running, { ...running, status: "completed" }]);
    });
  }

  for (const decision of ["allow", "deny"] as const) {
    test(`correlates an actual SDK permission ${decision} with its tool call rather than the control request id`, async () => {
      const observed = recorder();
      let approvedCall: string | undefined;
      await withControlledClaude(async (run) => {
        await run(
          {
            decision,
            steps: [
              startMessage("msg-approval"),
              {
                type: "control_request",
                request_id: "control-request-not-call-id",
                request: {
                  subtype: "can_use_tool",
                  tool_name: "Bash",
                  tool_use_id: "call-approved",
                  input: { command: "printf approved", description: "PRIVATE_APPROVAL" },
                  permission_suggestions: [],
                },
              },
              toolStart("call-approved", "Bash"),
              toolInput('{"command":"printf approved","description":"PRIVATE_APPROVAL"}'),
              stream({ type: "content_block_stop", index: 0 }),
              assistant("msg-approval", [
                use("call-approved", "Bash", { command: "printf approved" }),
              ]),
              toolResult("call-approved", decision === "deny"),
            ],
          },
          {
            ...observed,
            onApproval: async ({ callId }) => {
              approvedCall = callId;

              expect(observed.activities.at(-1)).toEqual({
                callId: "call-approved",
                toolName: "Bash",
                status: "running",
                operation: { command: "printf approved" },
              });

              return decision === "allow"
                ? { decision: "allow" }
                : { decision: "deny", message: "User denied this call." };
            },
          },
        );
      });

      expect(approvedCall).toBe("call-approved");
      expect(observed.activities).toEqual([
        {
          callId: "call-approved",
          toolName: "Bash",
          status: "running",
          operation: { command: "printf approved" },
        },
        {
          callId: "call-approved",
          toolName: "Bash",
          status: decision === "allow" ? "completed" : "failed",
          operation: { command: "printf approved" },
        },
      ]);
    });
  }

  test("cancellation rejects the turn without inventing completion for unfinished input", async () => {
    const observed = recorder();
    const controller = new AbortController();
    await withControlledClaude(async (run) => {
      const turn = run(
        {
          holdOpen: true,
          steps: [
            startMessage("msg-cancel"),
            toolStart("unfinished", "Bash"),
            toolInput('{"command":"never finished'),
            text("cancel-boundary"),
          ],
        },
        {
          ...observed,
          signal: controller.signal,
          onText: async (value) => {
            await observed.onText(value);
            controller.abort(new Error("Controlled cancellation"));
          },
        },
      );

      await expect(turn).rejects.toThrow();
    });

    expect(controller.signal.aborted).toBe(true);
    expect(observed.texts).toEqual(["cancel-boundary"]);
    expect(observed.activities).toEqual([
      { callId: "unfinished", toolName: "Bash", status: "pending", operation: {} },
    ]);
  });

  test("forwards top-level thinking once, separately from text, and ignores a child's thinking", async () => {
    const observed = recorder();
    const thoughts: string[] = [];
    const signature = "controlled-signature";

    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            startMessage("msg-streamed"),
            thinking("Weigh "),
            thinking("the options."),
            thinking("Child reasoning.", "native-parent"),
            text("Answer."),
            assistant("msg-streamed", [
              { type: "thinking", thinking: "Weigh the options.", signature },
              { type: "text", text: "Answer." },
            ]),
            assistant("msg-unstreamed", [
              { type: "thinking", thinking: "Then check again.", signature },
              { type: "text", text: " Checked." },
            ]),
          ],
        },
        { ...observed, onThinking: async (value) => void thoughts.push(value) },
      );
    });

    expect(thoughts).toEqual(["Weigh ", "the options.", "Then check again."]);
    expect(observed.texts).toEqual(["Answer.", " Checked."]);
  });
});
