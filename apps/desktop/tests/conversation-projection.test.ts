/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ConversationEvent, ConversationStatus } from "@chef/domain";

import { projectConversation } from "../src/renderer/pages/thread/model/conversation-projection";

type EventBody<Event = ConversationEvent> = Event extends ConversationEvent
  ? Omit<Event, "threadId" | "runId" | "sequence" | "createdAt">
  : never;

function history() {
  const events: ConversationEvent[] = [];
  const append = (runId: string, body: EventBody) => {
    events.push({
      threadId: "thread",
      runId,
      sequence: events.length + 1,
      createdAt: "2026-10-06",
      ...body,
    });
  };

  const message = (runId: string, messageId: string, text: string) => {
    append(runId, { type: "message-start", messageId, role: "assistant" });
    append(runId, { type: "message-delta", messageId, text });
  };

  return { events, append, message };
}

function responses(events: ReadonlyArray<ConversationEvent>) {
  return projectConversation(events).entries.flatMap((entry) =>
    entry.kind === "message" && entry.role === "assistant"
      ? [{ text: entry.text, complete: entry.complete, responseError: entry.responseError }]
      : [],
  );
}

describe("conversation Run outcome projection", () => {
  const outcomes: Array<[ConversationStatus, boolean]> = [
    ["failed", true],
    ["interrupted", true],
    ["cancelled", false],
  ];

  test.each(outcomes)(
    "%s ends only its own responses and preserves that outcome across a completed follow-up history",
    (status, responseError) => {
      const { events, append, message } = history();
      message("historical", "historical-response", "Previously completed answer.");
      append("historical", { type: "message-end", messageId: "historical-response" });
      append("historical", { type: "run-status", status: "completed", message: null });

      message("affected", "affected-first", "First part of the affected answer.");
      append("affected", { type: "message-end", messageId: "affected-first" });
      message("affected", "affected-second", "Partial second answer.");
      append("affected", { type: "run-status", status, message: "Run ended." });

      const ended = [
        { text: "Previously completed answer.", complete: true, responseError: false },
        { text: "First part of the affected answer.", complete: true, responseError },
        { text: "Partial second answer.", complete: true, responseError },
      ];

      expect(responses(events)).toEqual(ended);

      append("follow-up", { type: "run-status", status: "running", message: null });
      message("follow-up", "follow-up-response", "Recovered answer.");

      expect(responses(events).slice(0, 3)).toEqual(ended);

      append("follow-up", { type: "message-end", messageId: "follow-up-response" });
      append("follow-up", { type: "run-status", status: "completed", message: null });

      expect(responses(events)).toEqual([
        ...ended,
        { text: "Recovered answer.", complete: true, responseError: false },
      ]);

      expect(projectConversation(events).status).toBe("completed");
    },
  );

  test("a failed child retains its output and outcome without failing or ending its working parent response, which resumes after it", () => {
    const { events, append, message } = history();
    append("parent", { type: "run-status", status: "running", message: null });
    message("parent", "parent-response", "Parent is still working.");
    append("child", {
      type: "run-started",
      parentRunId: "parent",
      task: "Inspect the repository",
      tools: ["Read"],
    });

    message("child", "child-response", "Child partial output.");
    append("child", { type: "run-status", status: "failed", message: "Child execution failed." });

    const working = projectConversation(events);

    expect(working.status).toBe("running");
    expect(responses(events)).toEqual([
      { text: "Parent is still working.", complete: false, responseError: false },
    ]);

    expect(working.entries.filter((entry) => entry.kind === "delegation")).toEqual([
      expect.objectContaining({
        text: "Child partial output.",
        status: "failed",
        statusMessage: "Child execution failed.",
      }),
    ]);

    append("parent", {
      type: "message-delta",
      messageId: "parent-response",
      text: " Parent finished independently.",
    });

    append("parent", { type: "message-end", messageId: "parent-response" });
    append("parent", { type: "run-status", status: "completed", message: null });

    const completed = projectConversation(events);

    expect(completed.status).toBe("completed");
    expect(completed.entries.map((entry) => entry.kind)).toEqual([
      "message",
      "delegation",
      "message",
    ]);

    expect(responses(events)).toEqual([
      { text: "Parent is still working.", complete: true, responseError: false },
      { text: " Parent finished independently.", complete: true, responseError: false },
    ]);

    expect(completed.entries.filter((entry) => entry.kind === "delegation")).toEqual([
      expect.objectContaining({
        text: "Child partial output.",
        status: "failed",
        statusMessage: "Child execution failed.",
      }),
    ]);
  });

  test("a Run folds its narration, thinking and tools into one activity in the order the agent produced them", () => {
    const { events, append, message } = history();
    const tool = (callId: string, status: "running" | "completed") =>
      append("run", {
        type: "tool-activity",
        callId,
        toolName: "Read",
        status,
        operation: { path: `/workspace/${callId}.ts` },
      });

    append("run", { type: "run-status", status: "running", message: null });
    append("run", { type: "thinking-delta", text: "Where is " });
    append("run", { type: "thinking-delta", text: "the entry point?" });
    message("run", "response", "I explore first.");
    tool("read-a", "running");
    tool("read-b", "running");
    tool("read-a", "completed");
    append("run", { type: "message-delta", messageId: "response", text: "Then I edit." });
    tool("read-b", "completed");
    tool("read-c", "running");

    const shape = () =>
      projectConversation(events).entries.map((entry) =>
        entry.kind === "activity"
          ? {
              settled: entry.settled,
              steps: entry.steps.map((step) =>
                step.kind === "tool"
                  ? `${step.callId}:${entry.tools.find((item) => item.callId === step.callId)?.status}`
                  : `${step.kind}:${step.text}`,
              ),
            }
          : entry.kind === "message"
            ? { text: entry.text, interim: entry.interim }
            : entry.kind,
      );

    expect(shape()).toEqual([
      {
        settled: false,
        steps: [
          "thinking:Where is the entry point?",
          "narration:I explore first.",
          "read-a:completed",
          "read-b:completed",
          "narration:Then I edit.",
          "read-c:running",
        ],
      },
    ]);

    append("run", { type: "message-delta", messageId: "response", text: "Done." });

    expect(shape()).toEqual([
      expect.objectContaining({ settled: true }),
      { text: "Done.", interim: false },
    ]);

    append("run", { type: "thinking-delta", text: "One more check." });
    tool("read-d", "running");

    expect(shape()).toEqual([
      {
        settled: false,
        steps: [
          "thinking:Where is the entry point?",
          "narration:I explore first.",
          "read-a:completed",
          "read-b:completed",
          "narration:Then I edit.",
          "read-c:running",
          "narration:Done.",
          "thinking:One more check.",
          "read-d:running",
        ],
      },
    ]);

    append("run", { type: "message-delta", messageId: "response", text: "All set." });
    append("run", { type: "message-end", messageId: "response" });
    append("run", { type: "run-status", status: "completed", message: null });

    expect(shape()).toEqual([
      expect.objectContaining({ settled: true }),
      { text: "All set.", interim: false },
    ]);
  });

  test("a message steered into a running Run starts a new turn, so later work and replies follow it", () => {
    const { events, append, message } = history();
    const tool = (callId: string) =>
      append("run", {
        type: "tool-activity",
        callId,
        toolName: "Read",
        status: "completed",
        operation: { path: `/workspace/${callId}.ts` },
      });

    const user = (messageId: string, text: string) => {
      append("run", { type: "message-start", messageId, role: "user" });
      append("run", { type: "message-delta", messageId, text });
      append("run", { type: "message-end", messageId });
    };

    user("start", "Install the dependencies.");
    append("run", { type: "run-status", status: "running", message: null });
    tool("read-a");
    message("run", "first", "Using npm.");
    append("run", { type: "message-end", messageId: "first" });
    user("steer", "Use pnpm instead.");
    tool("read-b");
    message("run", "second", "Switched to pnpm.");
    append("run", { type: "message-end", messageId: "second" });
    append("run", { type: "run-status", status: "completed", message: null });

    expect(
      projectConversation(events).entries.map((entry) =>
        entry.kind === "activity"
          ? entry.steps.map((step) => (step.kind === "tool" ? step.callId : step.text))
          : entry.kind === "message"
            ? `${entry.role}:${entry.text}`
            : entry.kind,
      ),
    ).toEqual([
      "user:Install the dependencies.",
      ["read-a"],
      "assistant:Using npm.",
      "user:Use pnpm instead.",
      ["read-b"],
      "assistant:Switched to pnpm.",
    ]);
  });

  test("a running child reports its start, tool count and latest tool without adding tools to the parent activity", () => {
    const { events, append } = history();
    append("parent", { type: "run-status", status: "running", message: null });
    append("child", {
      type: "run-started",
      parentRunId: "parent",
      task: "Inspect the repository",
      tools: ["Read", "Grep"],
    });

    const tool = (callId: string, toolName: string, status: "running" | "completed") =>
      append("child", {
        type: "tool-activity",
        callId,
        toolName,
        status,
        operation:
          toolName === "Read" ? { path: "src/main.ts" } : { pattern: "projectConversation" },
      });

    tool("read", "Read", "running");
    tool("read", "Read", "completed");
    tool("grep", "Grep", "running");
    tool("read", "Read", "completed");

    const working = projectConversation(events);

    expect(working.entries.filter((entry) => entry.kind === "delegation")).toEqual([
      expect.objectContaining({
        status: "running",
        startedAt: "2026-10-06",
        toolCalls: 2,
        latestTool: {
          callId: "grep",
          toolName: "Grep",
          status: "running",
          operation: { pattern: "projectConversation" },
        },
      }),
    ]);

    expect(working.entries.filter((entry) => entry.kind === "activity")).toEqual([
      expect.objectContaining({ runId: "parent", tools: [] }),
    ]);
  });
});

describe("conversation message metadata and rewinds", () => {
  test("each message carries the time its message-start was recorded", () => {
    const events: ConversationEvent[] = [
      {
        threadId: "thread",
        runId: "run",
        sequence: 1,
        createdAt: "2026-10-06T14:32:00.000Z",
        type: "message-start",
        messageId: "prompt",
        role: "user",
      },
      {
        threadId: "thread",
        runId: "run",
        sequence: 2,
        createdAt: "2026-10-06T14:32:01.000Z",
        type: "message-delta",
        messageId: "prompt",
        text: "Where is the flour?",
      },
      {
        threadId: "thread",
        runId: "run",
        sequence: 3,
        createdAt: "2026-10-06T14:32:05.000Z",
        type: "message-start",
        messageId: "answer",
        role: "assistant",
      },
      {
        threadId: "thread",
        runId: "run",
        sequence: 4,
        createdAt: "2026-10-06T14:32:09.000Z",
        type: "message-delta",
        messageId: "answer",
        text: "On the top shelf.",
      },
    ];

    expect(
      projectConversation(events).entries.flatMap((entry) =>
        entry.kind === "message" ? [[entry.messageId, entry.role, entry.createdAt]] : [],
      ),
    ).toEqual([
      ["prompt", "user", "2026-10-06T14:32:00.000Z"],
      ["answer", "assistant", "2026-10-06T14:32:05.000Z"],
    ]);
  });

  test("a rewind drops the runs it names and restores the kept run's status", () => {
    const { events, append, message } = history();
    append("kept", { type: "message-start", messageId: "kept-prompt", role: "user" });
    append("kept", { type: "message-delta", messageId: "kept-prompt", text: "First" });
    message("kept", "kept-answer", "Kept answer.");
    append("kept", { type: "message-end", messageId: "kept-answer" });
    append("kept", { type: "run-status", status: "completed", message: null });

    append("dropped", { type: "message-start", messageId: "dropped-prompt", role: "user" });
    append("dropped", { type: "message-delta", messageId: "dropped-prompt", text: "Second" });
    append("child", {
      type: "run-started",
      parentRunId: "dropped",
      task: "Look around",
      tools: [],
    });

    message("dropped", "dropped-answer", "Dropped answer.");
    append("dropped", { type: "run-status", status: "failed", message: "Broke." });

    append("dropped", { type: "conversation-rewound", runIds: ["dropped", "child"] });

    const projection = projectConversation(events);

    expect(
      projection.entries.map((entry) => (entry.kind === "message" ? entry.text : entry.kind)),
    ).toEqual(["First", "Kept answer."]);

    expect(projection.status).toBe("completed");
    expect(projection.statusMessage).toBeNull();
  });
});
