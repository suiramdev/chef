/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ThreadEvent } from "@chef/domain";

import {
  agentTrace,
  conversationMeta,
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
      agents: [],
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

  test("an agent asked during the Run is a step of its chain of thought holding the exchange, live while it answers, with nested hand-offs inside, whichever of the ask and the consult was recorded first", () => {
    const reviewer = { botId: "reviewer", name: "Reviewer" };
    const dev = { botId: "dev", name: "Dev" };
    const lead = { botId: "lead", name: "Lead" };
    const { append, tool, trace, entries } = run();
    const consult = (
      second: number,
      runId: string,
      body: { agent: typeof dev; requestedBy: typeof dev; requesterRunId: string },
      mission: string,
      requesterCallId: string,
    ) =>
      append(
        second,
        {
          type: "run-started",
          parentRunId: "run",
          mission,
          tools: [],
          kind: "consult",
          ...body,
          requesterCallId,
        },
        runId,
      );

    consult(
      1,
      "review",
      { agent: reviewer, requestedBy: lead, requesterRunId: "run" },
      "Check the ordering.",
      "ask-1",
    );

    tool(1, "ask-1", "ask_agent", "running");
    consult(
      2,
      "nested",
      { agent: dev, requestedBy: reviewer, requesterRunId: "review" },
      "Replays?",
      "ask-nested",
    );

    append(3, { type: "message-start", messageId: "dev", role: "assistant" }, "nested");
    append(3, { type: "message-delta", messageId: "dev", text: "Yes, in order." }, "nested");
    append(4, { type: "run-status", status: "completed", message: null }, "nested");

    const working = trace();
    const step = working.steps.at(-1);

    expect(step).toMatchObject({
      kind: "conversation",
      id: "ask-1",
      agent: reviewer,
      status: "active",
      title: "Waiting for Reviewer",
    });

    expect(working.current).toBe("Waiting for Reviewer");
    expect(
      step?.kind === "conversation" && step.delegation.exchanges.map((item) => item.text),
    ).toEqual(["Yes, in order."]);

    append(5, { type: "message-start", messageId: "answer", role: "assistant" }, "review");
    append(5, { type: "message-delta", messageId: "answer", text: "Ordering is fine." }, "review");
    append(6, { type: "run-status", status: "completed", message: null }, "review");
    tool(6, "ask-1", "ask_agent", "completed");
    append(8, { type: "run-status", status: "completed", message: null });

    const done = trace();

    expect(done.steps.at(-1)).toMatchObject({
      kind: "conversation",
      status: "complete",
      title: "Talked to Reviewer",
      duration: 5,
    });

    expect(done.summary).toMatchObject({ others: 0, agents: [reviewer] });

    expect(
      entries().filter((entry) => entry.kind === "delegation"),
      "the exchange is not also an entry of its own",
    ).toEqual([]);

    const late = run();

    late.tool(1, "ask-2", "ask_agent", "running");
    late.append(
      2,
      {
        type: "run-started",
        parentRunId: "run",
        mission: "Late consult.",
        tools: [],
        kind: "consult",
        agent: reviewer,
        requestedBy: lead,
        requesterRunId: "run",
        requesterCallId: "ask-2",
      },
      "late",
    );

    expect(late.trace().steps.at(-1)).toMatchObject({ kind: "conversation", id: "ask-2" });
  });

  test("an approval asked anywhere down a conversation turns its step and the trace to waiting, titled for the approval and with no meta, like the Live story", () => {
    const reviewer = { botId: "reviewer", name: "Reviewer" };
    const dev = { botId: "dev", name: "Dev" };
    const lead = { botId: "lead", name: "Lead" };
    const { append, tool, trace } = run();
    const consult = (
      second: number,
      runId: string,
      agent: typeof dev,
      requestedBy: typeof dev,
      requesterRunId: string,
      requesterCallId: string,
    ) =>
      append(
        second,
        {
          type: "run-started",
          parentRunId: "run",
          mission: "Check it.",
          tools: [],
          kind: "consult",
          agent,
          requestedBy,
          requesterRunId,
          requesterCallId,
        },
        runId,
      );

    tool(1, "ask-1", "ask_agent", "running");
    consult(1, "review", reviewer, lead, "run", "ask-1");

    const asking = trace();
    const live = asking.steps.at(-1);

    expect(live).toMatchObject({ status: "active", title: "Waiting for Reviewer" });
    expect(live?.kind === "conversation" && conversationMeta(live, 1)).toBeUndefined();

    consult(2, "nested", dev, reviewer, "review", "ask-nested");
    append(3, { type: "run-status", status: "awaiting-approval", message: null }, "nested");

    const waiting = trace();
    const held = waiting.steps.at(-1);

    expect(waiting.outcome).toBe("waiting");
    expect(held).toMatchObject({
      kind: "conversation",
      status: "waiting",
      title: "Waiting for your approval",
    });

    expect(held?.kind === "conversation" && conversationMeta(held, 1)).toBeUndefined();

    append(4, { type: "run-status", status: "completed", message: null }, "nested");
    append(5, { type: "run-status", status: "completed", message: null }, "review");
    tool(6, "ask-1", "ask_agent", "completed");

    const done = trace();
    const talked = done.steps.at(-1);

    expect(done.outcome).toBe("working");
    expect(talked).toMatchObject({ status: "complete", title: "Talked to Reviewer" });
    expect(talked?.kind === "conversation" && conversationMeta(talked, 2)).toBe("2 messages · 4s");
  });

  test("asks no tool call claims, like a delegated mission's, still fold into the conversation they continue", () => {
    const reviewer = { botId: "reviewer", name: "Reviewer" };
    const dev = { botId: "dev", name: "Dev" };
    const { append, entries } = run();

    append(
      1,
      {
        type: "run-started",
        parentRunId: "run",
        mission: "Build it.",
        tools: [],
        kind: "delegation",
      },
      "mission",
    );

    for (const [second, runId, callId] of [
      [2, "first", "ask-1"],
      [4, "second", "ask-2"],
    ] as const)
      append(
        second,
        {
          type: "run-started",
          parentRunId: "run",
          mission: `Question ${runId}`,
          tools: [],
          kind: "consult",
          agent: reviewer,
          requestedBy: dev,
          requesterRunId: "mission",
          requesterCallId: callId,
        },
        runId,
      );

    const conversations = entries().filter(
      (entry) => entry.kind === "delegation" && entry.consult !== null,
    );

    expect(conversations).toEqual([
      expect.objectContaining({ id: "first", rounds: [expect.objectContaining({ id: "second" })] }),
    ]);
  });

  test("a consult recorded before asks named their tool call still renders in the ask_agent step that was open when it started, skipping a refused ask", () => {
    const reviewer = { botId: "reviewer", name: "Reviewer" };
    const dev = { botId: "dev", name: "Dev" };
    const lead = { botId: "lead", name: "Lead" };
    const { append, tool, trace, entries } = run();
    const consult = (second: number, runId: string, agent: typeof dev) =>
      append(
        second,
        {
          type: "run-started",
          parentRunId: "run",
          mission: `Ask ${agent.name}.`,
          tools: [],
          kind: "consult",
          agent,
          requestedBy: lead,
          requesterRunId: "run",
        },
        runId,
      );

    tool(1, "refused", "ask_agent", "running");
    tool(1, "refused", "ask_agent", "failed");
    tool(2, "ask-dev", "ask_agent", "running");
    consult(3, "dev-run", dev);
    append(4, { type: "run-status", status: "completed", message: null }, "dev-run");
    tool(4, "ask-dev", "ask_agent", "completed");
    tool(5, "ask-reviewer", "ask_agent", "running");
    consult(5, "reviewer-run", reviewer);
    append(6, { type: "run-status", status: "completed", message: null }, "reviewer-run");
    tool(6, "ask-reviewer", "ask_agent", "completed");
    append(7, { type: "run-status", status: "completed", message: null });

    const view = trace();

    expect(
      view.steps.map((step) => [step.id, step.kind === "conversation" ? step.title : step.kind]),
    ).toEqual([
      ["refused", "tool"],
      ["ask-dev", "Talked to Dev"],
      ["ask-reviewer", "Talked to Reviewer"],
    ]);

    expect(view.summary.agents).toEqual([dev, reviewer]);
    expect(entries().filter((entry) => entry.kind === "delegation")).toEqual([]);
  });

  test("parallel asks a legacy consult cannot tell apart leave it as an exchange of its own rather than risk the wrong step", () => {
    const reviewer = { botId: "reviewer", name: "Reviewer" };
    const dev = { botId: "dev", name: "Dev" };
    const lead = { botId: "lead", name: "Lead" };
    const { append, tool, trace, entries } = run();
    const consult = (second: number, runId: string, agent: typeof dev) =>
      append(
        second,
        {
          type: "run-started",
          parentRunId: "run",
          mission: `Ask ${agent.name}.`,
          tools: [],
          kind: "consult",
          agent,
          requestedBy: lead,
          requesterRunId: "run",
        },
        runId,
      );

    tool(1, "ask-dev", "ask_agent", "running");
    tool(1, "ask-reviewer", "ask_agent", "running");
    consult(2, "reviewer-run", reviewer);
    consult(2, "dev-run", dev);

    expect(trace().steps.map((step) => [step.id, step.kind])).toEqual([
      ["ask-dev", "tool"],
      ["ask-reviewer", "tool"],
    ]);

    expect(
      entries()
        .filter((entry) => entry.kind === "delegation")
        .map((entry) => entry.id),
    ).toEqual(["reviewer-run", "dev-run"]);
  });

  test("parallel asks to different agents each hold their own exchange, even recorded out of order", () => {
    const reviewer = { botId: "reviewer", name: "Reviewer" };
    const dev = { botId: "dev", name: "Dev" };
    const lead = { botId: "lead", name: "Lead" };
    const { append, tool, trace, entries } = run();
    const consult = (second: number, runId: string, agent: typeof dev, requesterCallId: string) =>
      append(
        second,
        {
          type: "run-started",
          parentRunId: "run",
          mission: `Ask ${agent.name}.`,
          tools: [],
          kind: "consult",
          agent,
          requestedBy: lead,
          requesterRunId: "run",
          requesterCallId,
        },
        runId,
      );

    consult(1, "reviewer-run", reviewer, "ask-reviewer");
    tool(1, "ask-dev", "ask_agent", "running");
    consult(2, "dev-run", dev, "ask-dev");
    tool(2, "ask-reviewer", "ask_agent", "running");
    append(3, { type: "message-start", messageId: "dev", role: "assistant" }, "dev-run");
    append(3, { type: "message-delta", messageId: "dev", text: "Built." }, "dev-run");
    append(4, { type: "message-start", messageId: "rev", role: "assistant" }, "reviewer-run");
    append(4, { type: "message-delta", messageId: "rev", text: "Approved." }, "reviewer-run");

    const steps = trace().steps.map((step) =>
      step.kind === "conversation"
        ? [step.id, step.agent.name, step.delegation.text]
        : [step.id, step.kind],
    );

    expect(steps).toEqual([
      ["ask-dev", "Dev", "Built."],
      ["ask-reviewer", "Reviewer", "Approved."],
    ]);

    expect(entries().filter((entry) => entry.kind === "delegation")).toEqual([]);
  });

  test("a consult still answering when the asker's Run ends reads as cut short, stopped or interrupted like the Run", () => {
    const reviewer = { botId: "reviewer", name: "Reviewer" };
    const lead = { botId: "lead", name: "Lead" };

    for (const [status, note] of [
      ["cancelled", "Stopped"],
      ["interrupted", "Interrupted"],
    ] as const) {
      const { append, tool, trace } = run();

      tool(1, "ask-1", "ask_agent", "running");
      append(
        1,
        {
          type: "run-started",
          parentRunId: "run",
          mission: "Check it.",
          tools: [],
          kind: "consult",
          agent: reviewer,
          requestedBy: lead,
          requesterRunId: "run",
          requesterCallId: "ask-1",
        },
        "review",
      );

      append(2, { type: "run-status", status: "running", message: null }, "review");
      append(3, { type: "run-status", status, message: null });

      expect(trace().steps.at(-1), status).toMatchObject({
        kind: "conversation",
        status: "pending",
        note,
      });
    }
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
