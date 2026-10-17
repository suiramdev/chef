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
