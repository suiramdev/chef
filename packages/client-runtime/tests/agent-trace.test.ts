/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ThreadEvent } from "@chef/domain";

import { agentTrace, formatClock, formatDuration, traceBlocks } from "../src/agent-trace";
import { projectThread, type PrimaryActivity } from "../src/thread-projection";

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
  test("a worktree's setup names its repository, keeps its command, and still reads as run when it failed", () => {
    const { append, tool, trace } = run();
    const operation = { command: "bun install", path: "/worktrees/1/pantry" };

    tool(1, "setup", "workspace_setup", "running", operation);

    expect(trace().steps[0]).toMatchObject({
      tool: "command",
      status: "active",
      title: "Setting up pantry",
      summary: "bun install",
    });

    tool(2, "setup", "workspace_setup", "failed", operation);
    append(3, { type: "run-status", status: "completed", message: null });

    expect(trace().steps[0]).toMatchObject({
      status: "failed",
      title: "Ran the setup of pantry",
    });
  });

  test("a finished Run lists every action as its own row, each read included, with a title and a one-line summary, and names each kind of action once", () => {
    const { append, tool, trace } = run();

    append(1, { type: "thinking-delta", text: "Find where the matcher\n" });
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
    expect(view.steps.map((step) => [step.title, step.summary])).toEqual([
      ["Thought", "Find where the matcher drops slashes."],
      ["Read router.ts", "/repo/src/router.ts"],
      ["Read matcher.ts", "/repo/src/matcher.ts"],
      ["Edited matcher.ts", "/repo/src/matcher.ts"],
      ["Ran a command", "bun test matcher"],
      ["Searched the code", "trailingSlash"],
    ]);

    expect(view.steps[0]).toMatchObject({ kind: "thought", status: "complete", duration: 3 });
    expect(view.steps[4]).toMatchObject({ tool: "command", status: "failed", duration: 2 });
    expect(view.finished).toBe(6);
    expect(view.kinds).toEqual(["thought", "read", "edit", "command", "search"]);
    expect(formatDuration((view.endedAt! - view.startedAt) / 1000)).toBe("1m 12s");
  });

  test("a tool carries what the agent sent it and what came back, and a message to another agent names its recipient and text", () => {
    const { append, trace } = run();

    append(1, {
      type: "tool-activity",
      callId: "cmd",
      toolName: "bash",
      status: "completed",
      operation: { command: "ls" },
      input: '{"command":"ls"}',
      output: "README.md",
    });

    append(2, {
      type: "tool-activity",
      callId: "ask",
      toolName: "message_agent",
      status: "completed",
      operation: {},
      input: JSON.stringify({ agent: "Orbit", message: "Can you review\nthe matcher?" }),
      output: "Sent.",
    });

    append(3, {
      type: "tool-activity",
      callId: "tasks",
      toolName: "update_tasks",
      status: "completed",
      operation: {},
      input: '{"tasks":[]}',
    });

    append(4, { type: "run-status", status: "completed", message: null });

    expect(trace().steps).toEqual([
      expect.objectContaining({
        title: "Ran a command",
        input: '{"command":"ls"}',
        output: "README.md",
      }),
      expect.objectContaining({
        tool: "message",
        title: "Messaged Orbit",
        summary: "Can you review the matcher?",
        recipient: "Orbit",
        message: "Can you review\nthe matcher?",
      }),
      expect.objectContaining({ tool: "plan", title: "Updated the plan", output: null }),
    ]);
  });

  test("a failed edit keeps the wording of the attempt", () => {
    const { append, tool, trace } = run();

    tool(3, "edit-a", "edit", "failed", { path: "/repo/a.ts" });
    append(5, { type: "run-status", status: "completed", message: null });

    expect(trace().steps).toEqual([
      expect.objectContaining({ tool: "edit", status: "failed", title: "Editing a.ts" }),
    ]);
  });

  test("while the agent works, the latest action is the current one, replaced by each new action, and only finished actions are counted; an approval wait turns the trace to waiting", () => {
    const { append, tool, trace } = run();

    tool(1, "read", "read", "completed", { path: "/repo/a.ts" });
    tool(2, "cmd", "bash", "running", { command: "git push" });

    const working = trace();

    expect(working.outcome).toBe("working");
    expect(working.endedAt).toBeNull();
    expect(working.current).toMatchObject({
      id: "cmd",
      status: "active",
      title: "Running a command",
      summary: "git push",
    });

    expect(working.finished).toBe(1);
    expect(working.kinds).toEqual(["read"]);

    tool(3, "cmd", "bash", "completed", { command: "git push" });
    append(4, { type: "thinking-delta", text: "Pushed." });

    const thinking = trace();

    expect(thinking.current).toMatchObject({ kind: "thought", title: "Thinking" });
    expect(thinking.thinking).toBe("Pushed.");
    expect(thinking.finished).toBe(2);
    expect(thinking.kinds).toEqual(["read", "command"]);

    const { append: appendB, tool: toolB, trace: traceB } = run();

    toolB(1, "cmd", "bash", "pending", { command: "git push" });
    appendB(2, { type: "run-status", status: "awaiting-approval", message: null });

    expect(traceB().outcome).toBe("waiting");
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

  test("an effort change is an action of its own, with its summary, and the message sent to you ends the time spent on it", () => {
    const { append, trace } = run();

    append(1, { type: "thinking-delta", text: "Plan the reply." });
    append(1, {
      type: "effort-changed",
      effort: "high",
      previous: "medium",
      reason: "agent",
      note: "Hard bug",
    });

    append(2, { type: "message-start", messageId: "sent", role: "assistant", sent: true });
    append(2, { type: "message-delta", messageId: "sent", text: "On it." });
    append(2, { type: "message-end", messageId: "sent" });
    append(6, { type: "run-status", status: "completed", message: null });

    const view = trace();

    expect(view.steps.map((step) => [step.kind, step.title, step.summary])).toEqual([
      ["thought", "Thought", "Plan the reply."],
      ["effort", "Changed effort", "Medium → High"],
    ]);

    expect(view.kinds).toEqual(["thought", "effort"]);
    expect(formatDuration((view.endedAt! - view.startedAt) / 1000)).toBe("2s");
  });

  test("a sub-agent whose start is reported before the call that started it follows that call, and is the action in progress while it runs", () => {
    const { append, tool, trace } = run();

    append(
      1,
      {
        type: "run-started",
        parentRunId: "run",
        mission: "Inspect the hinge",
        tools: ["Read"],
        kind: "subagent",
      },
      "child",
    );

    tool(2, "spawn", "run_subagents", "running");

    const view = trace();

    expect(view.steps.map((step) => step.title)).toEqual(["Running sub-agents", "Sub-agent"]);
    expect(view.current).toMatchObject({ title: "Sub-agent", summary: "Inspect the hinge" });
  });

  test("tool calls in a row read as one line that counts files once, says how many failed, and names the call in progress", () => {
    const { append, tool, trace } = run();

    tool(1, "alone", "read", "completed", { path: "/repo/a.ts" });
    append(2, { type: "thinking-delta", text: "Now the fix." });
    tool(3, "edit-a", "edit", "completed", { path: "/repo/a.ts" });
    tool(4, "edit-b", "edit", "completed", { path: "/repo/a.ts" });
    tool(5, "types", "bash", "failed", { command: "tsc" });
    tool(6, "test", "bash", "running", { command: "bun test" });

    const blocks = () =>
      traceBlocks(trace().steps).map((block) =>
        block.kind === "step"
          ? block.step.title
          : [block.label, block.failed, block.current?.summary ?? null],
      );

    expect(blocks()).toEqual([
      "Read a.ts",
      "Thought",
      ["Edited 1 file, ran 2 commands", 1, "bun test"],
    ]);

    tool(7, "test", "bash", "completed", { command: "bun test" });
    append(8, { type: "run-status", status: "completed", message: null });

    expect(blocks().at(-1)).toEqual(["Edited 1 file, ran 2 commands", 1, null]);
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
