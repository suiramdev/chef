/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ThreadEvent } from "@chef/domain";

import {
  agentTrace,
  formatClock,
  formatDuration,
} from "../src/renderer/pages/mission/model/agent-trace";
import {
  projectThread,
  type PrimaryActivity,
} from "../src/renderer/pages/mission/model/thread-projection";

type EventBody<Event = ThreadEvent> = Event extends ThreadEvent
  ? Omit<Event, "missionId" | "runId" | "sequence" | "createdAt">
  : never;

function run() {
  const events: ThreadEvent[] = [];
  const append = (second: number, body: EventBody, runId = "run") =>
    events.push({
      missionId: "mission",
      runId,
      sequence: events.length + 1,
      createdAt: new Date(Date.UTC(2026, 9, 6, 14, 0, second)).toISOString(),
      ...body,
    });

  const tool = (
    second: number,
    callId: string,
    toolName: string,
    status: "pending" | "running" | "completed" | "failed",
    operation: { command?: string; path?: string; pattern?: string } = {},
  ) => append(second, { type: "tool-activity", callId, toolName, status, operation });

  const trace = () => {
    const activity = projectThread(events).entries.find(
      (entry): entry is PrimaryActivity => entry.kind === "activity",
    );

    if (!activity) throw new Error("Expected a chain of thought");

    return agentTrace(activity);
  };

  append(0, { type: "message-start", messageId: "prompt", role: "user" });
  append(0, { type: "message-delta", messageId: "prompt", text: "Fix the matcher" });
  append(0, { type: "run-status", status: "running", message: null });

  const entries = () => projectThread(events).entries;

  return { append, tool, trace, entries };
}

describe("Agent Trace steps", () => {
  test("a finished Run reads as ordered, typed steps: a thought, grouped reads, an edit and a failed command, summed up with how long the agent worked", () => {
    const { append, tool, trace } = run();

    append(1, { type: "thinking-delta", text: "Find where the matcher " });
    append(4, { type: "thinking-delta", text: "drops slashes." });
    tool(5, "read-a", "read", "running", { path: "/repo/src/router.ts" });
    tool(5, "read-a", "read", "completed", { path: "/repo/src/router.ts" });
    tool(6, "read-b", "Read", "completed", { path: "/repo/src/matcher.ts" });
    tool(7, "edit", "edit", "running", { path: "/repo/src/matcher.ts" });
    tool(9, "edit", "edit", "completed", { path: "/repo/src/matcher.ts" });
    tool(10, "test", "bash", "running", { command: "bun test matcher" });
    tool(12, "test", "bash", "failed", { command: "bun test matcher" });
    tool(13, "grep", "grep", "completed", { pattern: "trailingSlash" });
    append(72, { type: "run-status", status: "completed", message: null });

    const view = trace();

    expect(view.outcome).toBe("completed");
    expect(view.current).toBeNull();
    expect(view.steps.map((step) => step.kind)).toEqual([
      "thought",
      "reads",
      "tool",
      "tool",
      "tool",
    ]);

    expect(view.steps[0]).toMatchObject({
      kind: "thought",
      text: "Find where the matcher drops slashes.",
      status: "complete",
      duration: 3,
    });

    expect(view.steps[1]).toMatchObject({
      kind: "reads",
      paths: ["/repo/src/router.ts", "/repo/src/matcher.ts"],
    });

    expect(view.steps.slice(2)).toEqual([
      expect.objectContaining({
        tool: "edit",
        title: "Edited matcher.ts",
        status: "complete",
        path: "/repo/src/matcher.ts",
        duration: 2,
      }),
      expect.objectContaining({
        tool: "command",
        title: "Ran a command",
        status: "failed",
        command: "bun test matcher",
        duration: 2,
      }),
      expect.objectContaining({
        tool: "search",
        title: "Searched the code",
        pattern: "trailingSlash",
      }),
    ]);

    expect(view.summary).toEqual({
      commands: 1,
      reads: 2,
      edits: 1,
      searches: 1,
      others: 0,
      thought: 3,
    });

    expect(formatDuration((view.endedAt! - view.startedAt) / 1000)).toBe("1m 12s");
  });

  test("when a second read lands, the first read's row becomes the group, keeping its key so its entrance does not replay", () => {
    const { tool, trace } = run();

    tool(1, "read-a", "read", "completed", { path: "/repo/a.ts" });

    const single = trace();

    expect(single.steps).toEqual([expect.objectContaining({ kind: "tool", id: "read-a" })]);

    tool(2, "read-b", "read", "completed", { path: "/repo/b.ts" });

    const grouped = trace();

    expect(grouped.steps).toEqual([
      expect.objectContaining({ kind: "reads", paths: ["/repo/a.ts", "/repo/b.ts"] }),
    ]);

    expect(grouped.steps[0]!.id).toBe(single.steps[0]!.id);
  });

  test("a failed edit or read is not counted as a file edited or read", () => {
    const { append, tool, trace } = run();

    tool(1, "read-a", "read", "completed", { path: "/repo/a.ts" });
    tool(2, "read-b", "read", "failed", { path: "/repo/missing.ts" });
    tool(3, "edit-a", "edit", "failed", { path: "/repo/a.ts" });
    tool(4, "edit-b", "edit", "completed", { path: "/repo/b.ts" });
    append(5, { type: "run-status", status: "completed", message: null });

    const view = trace();

    expect(view.summary).toMatchObject({ reads: 1, edits: 1 });
    expect(view.steps).toContainEqual(
      expect.objectContaining({ tool: "edit", status: "failed", title: "Editing a.ts" }),
    );
  });

  test("while the agent works, the running step is active and names the status line; an approval wait turns the trace to waiting", () => {
    const { tool, trace } = run();

    tool(1, "read", "read", "completed", { path: "/repo/a.ts" });
    tool(2, "cmd", "bash", "running", { command: "git push" });

    const working = trace();

    expect(working.outcome).toBe("working");
    expect(working.endedAt).toBeNull();
    expect(working.current).toBe("Running a command");
    expect(working.steps.at(-1)).toMatchObject({ status: "active", title: "Running a command" });
    expect(working.steps[0]).toMatchObject({ kind: "tool", title: "Read a.ts" });

    const { append, tool: toolB, trace: traceB } = run();

    toolB(1, "cmd", "bash", "pending", { command: "git push" });
    append(2, { type: "run-status", status: "awaiting-approval", message: null });

    const waiting = traceB();

    expect(waiting.outcome).toBe("waiting");
  });

  test("a stopped Run marks the step it cut short and says it stopped", () => {
    const { append, tool, trace } = run();

    tool(1, "cmd", "bash", "running", { command: "sleep 3600" });
    append(9, { type: "run-status", status: "cancelled", message: null });

    const view = trace();

    expect(view.outcome).toBe("stopped");
    expect(view.steps).toEqual([
      expect.objectContaining({ status: "pending", note: "Stopped", title: "Ran a command" }),
    ]);

    expect(formatDuration((view.endedAt! - view.startedAt) / 1000)).toBe("9s");
  });

  test("a message sent once work has begun is a step where it went out, and a Run with no tools only thought", () => {
    const { append, trace } = run();

    append(1, { type: "thinking-delta", text: "Plan the reply." });
    append(2, { type: "message-start", messageId: "sent", role: "assistant", sent: true });
    append(2, { type: "message-delta", messageId: "sent", text: "On it." });
    append(2, { type: "message-end", messageId: "sent" });
    append(6, { type: "run-status", status: "completed", message: null });

    const view = trace();

    expect(view.steps.map((step) => step.kind)).toEqual(["thought", "sent"]);
    expect(view.thoughtOnly).toBe(true);
  });

  test("durations and the live clock read the way people say them", () => {
    expect(formatDuration(0.42)).toBe("0.4s");
    expect(formatDuration(12)).toBe("12s");
    expect(formatDuration(60)).toBe("1m");
    expect(formatDuration(72)).toBe("1m 12s");
    expect(formatClock(42)).toBe("0:42");
    expect(formatClock(725)).toBe("12:05");
  });
});
