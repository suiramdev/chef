/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ThreadEvent, ThreadStatus } from "@chef/domain";

import { effortStepText } from "../src/effort-step";
import { appendThreadEvent, projectThread } from "../src/thread-projection";

type EventBody<Event = ThreadEvent> = Event extends ThreadEvent
  ? Omit<Event, "missionId" | "runId" | "sequence" | "createdAt">
  : never;

function history() {
  const events: ThreadEvent[] = [];
  const append = (runId: string, body: EventBody) => {
    events.push({
      missionId: "mission",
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

function responses(events: ReadonlyArray<ThreadEvent>) {
  return projectThread(events).entries.flatMap((entry) =>
    entry.kind === "message" && entry.role === "assistant"
      ? [{ text: entry.text, complete: entry.complete, responseError: entry.responseError }]
      : [],
  );
}

describe("thread Run outcome projection", () => {
  const outcomes: Array<[ThreadStatus, boolean]> = [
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

      expect(projectThread(events).status).toBe("completed");
    },
  );

  test("a failed child retains its output and outcome without failing or ending its working parent response, which resumes after it", () => {
    const { events, append, message } = history();
    append("parent", { type: "run-status", status: "running", message: null });
    message("parent", "parent-response", "Parent is still working.");
    append("child", {
      type: "run-started",
      parentRunId: "parent",
      mission: "Inspect the repository",
      tools: ["Read"],
    });

    message("child", "child-response", "Child partial output.");
    append("child", { type: "run-status", status: "failed", message: "Child execution failed." });

    const working = projectThread(events);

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

    const completed = projectThread(events);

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
      projectThread(events).entries.map((entry) =>
        entry.kind === "activity"
          ? {
              settled: entry.settled,
              steps: entry.steps.map((step) =>
                step.kind === "tool"
                  ? `${step.callId}:${entry.tools.find((item) => item.callId === step.callId)?.status}`
                  : step.kind === "effort"
                    ? `effort:${step.effort}`
                    : step.kind === "entry"
                      ? `entry:${step.entry.kind}`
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

  test("work counts as finished once the run whose agent said so completes, until the user writes again", () => {
    const { events, append } = history();
    const user = (runId: string) => {
      append(runId, { type: "message-start", messageId: `${runId}-user`, role: "user" });
      append(runId, { type: "run-status", status: "running", message: null });
    };

    const reply = (runId: string, workDone?: boolean) =>
      append(runId, {
        type: "message-start",
        messageId: `${runId}-reply`,
        role: "assistant",
        sent: true,
        workDone,
      });

    const end = (runId: string, status: "completed" | "failed") =>
      append(runId, { type: "run-status", status, message: null });

    const finished = () => projectThread(events).workDoneMessageId;

    user("first");
    reply("first");
    end("first", "completed");

    expect(finished()).toBeNull();

    user("second");
    reply("second", true);

    expect(finished()).toBeNull();

    end("second", "completed");

    expect(finished()).toBe("second-reply");

    user("third");

    expect(finished()).toBeNull();

    reply("third", true);
    end("third", "failed");

    expect(finished()).toBeNull();
  });

  test("a lost connection lasts through the turn that resumes the work, until the model answers", () => {
    const { events, append, message } = history();
    const loss = () => projectThread(events).connectionLoss;
    const prompt = (runId: string) => {
      append(runId, { type: "message-start", messageId: `${runId}-user`, role: "user" });
      append(runId, { type: "run-status", status: "running", message: null });
    };

    const drop = (runId: string) =>
      append(runId, {
        type: "run-status",
        status: "failed",
        message: "Request timed out.",
        reason: "connection",
      });

    prompt("first");
    message("first", "partial", "Half of");
    drop("first");

    expect(loss()).toEqual({ message: "Request timed out.", resuming: false });

    prompt("second");

    expect(loss()).toEqual({ message: "Request timed out.", resuming: true });

    drop("second");

    expect(loss()).toEqual({ message: "Request timed out.", resuming: false });

    prompt("third");
    message("third", "answer", "Back.");

    expect(loss()).toBeNull();

    drop("third");
    prompt("fourth");
    append("fourth", { type: "run-status", status: "cancelled", message: "Stopped." });

    expect(loss()).toBeNull();

    prompt("fifth");
    append("fifth", { type: "run-status", status: "failed", message: "Signed out." });

    expect(loss()).toBeNull();
  });

  test("a proposed rule follows the reply until the user answers: saved, its line takes the proposal's place; refused, it goes away", () => {
    const { events, append, message } = history();
    const kinds = () => projectThread(events).entries.map((entry) => entry.kind);
    const rule = "Never edit generated files.";

    message("run", "reply", "Left it alone.");
    append("run", { type: "message-end", messageId: "reply" });
    append("run", { type: "rule-proposed", proposalId: "proposal", rule });
    append("run", { type: "run-status", status: "completed", message: null });

    expect(kinds()).toEqual(["message", "rule-proposal"]);

    const waiting = [...events];

    append("run", { type: "rule-refused", proposalId: "proposal" });

    expect(kinds()).toEqual(["message"]);

    events.splice(0, events.length, ...waiting);
    message("next", "later", "Next task done.");
    append("run", {
      type: "agent-learned",
      changeId: "change",
      proposalId: "proposal",
      kind: "rule",
      created: true,
      target: null,
      summary: "Never edit generated files: change their source.",
    });

    expect(kinds()).toEqual(["message", "agent-learned", "message"]);

    append("run", { type: "agent-change-undone", changeId: "change" });

    expect(projectThread(events).entries[1]).toMatchObject({
      change: { summary: "Never edit generated files: change their source." },
      undone: true,
    });
  });

  describe("messages an agent sends", () => {
    const sending = () => {
      const { events, append, message } = history();
      const send = (messageId: string, text: string) => {
        append("run", { type: "message-start", messageId, role: "assistant", sent: true });
        append("run", { type: "message-delta", messageId, text });
        append("run", { type: "message-end", messageId });
      };

      const tool = (callId: string) =>
        append("run", {
          type: "tool-activity",
          callId,
          toolName: "Read",
          status: "completed",
          operation: { path: `/workspace/${callId}.ts` },
        });

      const shape = () =>
        projectThread(events).entries.map((entry) =>
          entry.kind === "activity"
            ? entry.steps.map((step) =>
                step.kind === "tool"
                  ? step.callId
                  : step.kind === "effort"
                    ? `effort:${step.effort}`
                    : step.kind === "entry"
                      ? `entry:${step.entry.kind}`
                      : `${step.kind}:${step.text}`,
              )
            : entry.kind === "message"
              ? `${entry.sent ? "sent" : "reply"}:${entry.text}`
              : entry.kind,
        );

      append("run", { type: "run-status", status: "running", message: null });

      return { events, append, message, send, tool, shape };
    };

    test("each message the agent sends follows the work that led to it, and what it only notes after its last message joins that message's work once the turn ends", () => {
      const { append, message, send, tool, shape } = sending();

      message("run", "log", "Let me acknowledge first.");
      send("ack", "On it: reading the router.");
      tool("read-a");
      append("run", { type: "message-delta", messageId: "log", text: "Router read." });
      tool("read-b");
      send("progress", "Found the bug in the matcher.");
      tool("read-c");
      send("result", "Fixed: the matcher now trims slashes.");
      append("run", { type: "message-delta", messageId: "log", text: "I sent the summary." });

      const said = [
        ["narration:Let me acknowledge first."],
        "sent:On it: reading the router.",
        ["read-a", "narration:Router read.", "read-b"],
        "sent:Found the bug in the matcher.",
      ];

      expect(shape()).toEqual([
        ...said,
        ["read-c"],
        "sent:Fixed: the matcher now trims slashes.",
        ["narration:I sent the summary."],
      ]);

      append("run", { type: "message-end", messageId: "log" });
      append("run", { type: "run-status", status: "completed", message: null });

      expect(shape()).toEqual([
        ...said,
        ["read-c", "narration:I sent the summary."],
        "sent:Fixed: the matcher now trims slashes.",
      ]);
    });

    test("plain text that ends the turn after more work than the last sent message is shown as the reply", () => {
      const { append, message, send, tool, shape } = sending();

      send("ack", "On it.");
      tool("read-a");
      message("run", "answer", "The matcher drops trailing slashes.");
      append("run", { type: "message-end", messageId: "answer" });
      append("run", { type: "run-status", status: "completed", message: null });

      expect(shape()).toEqual([
        "sent:On it.",
        ["read-a"],
        "reply:The matcher drops trailing slashes.",
      ]);
    });

    test("a message sent mid-work completes the thinking behind it, and new thinking runs below it until the turn ends", () => {
      const { events, append, send, tool, shape } = sending();
      const states = () =>
        projectThread(events).entries.flatMap((entry) =>
          entry.kind === "activity" ? [[entry.id, entry.status, entry.settled]] : [],
        );

      append("run", { type: "thinking-delta", text: "Read the router first." });
      tool("read-a");
      send("progress", "Found the matcher.");

      expect(shape()).toEqual([
        ["thinking:Read the router first.", "read-a"],
        "sent:Found the matcher.",
        [],
      ]);

      expect(states()).toEqual([
        ["run:activity", "completed", true],
        ["run:activity:1", "running", false],
      ]);

      append("run", { type: "thinking-delta", text: "Now the fix." });
      tool("read-b");
      send("result", "Fixed.");

      append("run", { type: "run-status", status: "cancelled", message: null });

      expect(shape()).toEqual([
        ["thinking:Read the router first.", "read-a"],
        "sent:Found the matcher.",
        ["thinking:Now the fix.", "read-b"],
        "sent:Fixed.",
      ]);

      expect(states()).toEqual([
        ["run:activity", "completed", true],
        ["run:activity:1", "completed", true],
      ]);
    });

    test("work-log text still streaming keeps its fold working, and a bot's work log names the bot", () => {
      const { events, append } = history();
      const author = {
        type: "bot" as const,
        botId: "00000000-0000-4000-8000-0000000000b0",
        name: "Dev",
      };

      append("reply", {
        type: "run-started",
        parentRunId: "root",
        mission: "Answer",
        tools: [],
        kind: "reply",
        agent: { botId: author.botId, name: "Dev" },
      });

      append("reply", {
        type: "message-start",
        messageId: "ack",
        role: "assistant",
        author,
        sent: true,
      });

      append("reply", { type: "message-delta", messageId: "ack", text: "On it." });
      append("reply", { type: "message-end", messageId: "ack" });
      append("reply", { type: "message-start", messageId: "log", role: "assistant", author });
      append("reply", { type: "message-delta", messageId: "log", text: "Thinking aloud." });

      const activity = projectThread(events).entries.find((entry) => entry.kind === "activity");

      expect(activity).toMatchObject({
        agent: { name: "Dev" },
        settled: false,
        status: "running",
      });

      append("reply", { type: "message-end", messageId: "log" });

      expect(
        projectThread(events).entries.find((entry) => entry.kind === "activity"),
      ).toMatchObject({ settled: true });
    });
  });

  test("a message steered into a running Run ends the thinking it interrupts, keeps what the agent had said, and new thinking runs below it", () => {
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

    const folds = () => projectThread(events).entries.filter((entry) => entry.kind === "activity");

    const interrupted = [
      expect.objectContaining({ settled: true, status: "completed" }),
      expect.objectContaining({ settled: false, status: "running" }),
    ];

    expect(folds()).toEqual(interrupted);

    tool("read-b");

    expect(folds()).toEqual(interrupted);

    message("run", "second", "Switched to pnpm.");
    append("run", { type: "message-end", messageId: "second" });
    append("run", { type: "run-status", status: "completed", message: null });

    expect(
      projectThread(events).entries.map((entry) =>
        entry.kind === "activity"
          ? entry.steps.map((step) =>
              step.kind === "tool"
                ? step.callId
                : step.kind === "effort"
                  ? step.effort
                  : step.kind === "entry"
                    ? step.entry.kind
                    : step.text,
            )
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

  test("a sub-agent shows its latest step live and keeps as its answer only what it wrote after its last tool call", () => {
    const { events, append } = history();
    const subagent = () => {
      const entry = projectThread(events).entries.find((item) => item.kind === "delegation");

      if (entry?.kind !== "delegation") throw new Error("The sub-agent is not in the thread.");

      return entry;
    };

    append("parent", { type: "run-status", status: "running", message: null });
    append("child", {
      type: "run-started",
      parentRunId: "parent",
      mission: "Find what squeaks.",
      tools: ["Read", "Grep", "Glob"],
      kind: "subagent",
      requesterRunId: "parent",
      requesterCallId: "spawn",
    });

    append("child", { type: "thinking-delta", text: "Where could it be?" });

    expect(subagent()).toMatchObject({ subagent: true, thinking: true, toolCalls: 0 });

    append("child", { type: "message-start", messageId: "answer", role: "assistant" });
    append("child", { type: "message-delta", messageId: "answer", text: "Looking around." });
    append("child", {
      type: "tool-activity",
      callId: "read",
      toolName: "read",
      status: "running",
      operation: { path: "/pantry/hinge.txt" },
    });

    expect(subagent()).toMatchObject({
      thinking: false,
      text: "",
      latestTool: { toolName: "read", status: "running" },
    });

    append("child", { type: "message-delta", messageId: "answer", text: "The hinge squeaks." });
    append("child", {
      type: "run-usage",
      phase: "delegation",
      sessionId: "session",
      report: {
        complete: true,
        costUsd: null,
        durationMs: null,
        apiDurationMs: null,
        models: [
          {
            model: "faux/m1",
            costUsd: null,
            inputTokens: 1200,
            outputTokens: 300,
            cacheReadTokens: 5000,
            cacheWriteTokens: null,
          },
        ],
      },
    });

    append("child", { type: "run-status", status: "completed", message: null });

    expect(subagent()).toMatchObject({
      status: "completed",
      text: "The hinge squeaks.",
      tokens: 1500,
      endedAt: "2026-10-06",
    });
  });

  test("a running child reports its start, tool count and latest tool without adding tools to the parent activity", () => {
    const { events, append } = history();
    append("parent", { type: "run-status", status: "running", message: null });
    append("child", {
      type: "run-started",
      parentRunId: "parent",
      mission: "Inspect the repository",
      tools: ["Read", "Grep"],
    });

    const tool = (callId: string, toolName: string, status: "running" | "completed") =>
      append("child", {
        type: "tool-activity",
        callId,
        toolName,
        status,
        operation: toolName === "Read" ? { path: "src/main.ts" } : { pattern: "projectThread" },
      });

    tool("read", "Read", "running");
    tool("read", "Read", "completed");
    tool("grep", "Grep", "running");
    tool("read", "Read", "completed");

    const working = projectThread(events);

    expect(working.entries.filter((entry) => entry.kind === "delegation")).toEqual([
      expect.objectContaining({
        status: "running",
        startedAt: "2026-10-06",
        toolCalls: 2,
        latestTool: {
          callId: "grep",
          toolName: "Grep",
          status: "running",
          operation: { pattern: "projectThread" },
        },
      }),
    ]);

    expect(working.entries.filter((entry) => entry.kind === "activity")).toEqual([
      expect.objectContaining({ runId: "parent", tools: [] }),
    ]);
  });
});

describe("intermediate output of a turn", () => {
  test("hand-offs and notes fold into the turn's chain of thought, while errors and messages stay in the chat", () => {
    const { events, append } = history();

    append("run", { type: "message-start", messageId: "prompt", role: "user" });
    append("run", { type: "message-delta", messageId: "prompt", text: "Fix the hinge" });
    append("run", { type: "run-status", status: "running", message: null });
    append("run", { type: "notice", level: "info", text: "lint: watching files" });
    append("child", {
      type: "run-started",
      parentRunId: "run",
      mission: "Inspect the hinge",
      tools: ["Read"],
      kind: "subagent",
    });

    append("run", {
      type: "tool-activity",
      callId: "spawn",
      toolName: "run_subagents",
      status: "running",
      operation: {},
    });

    append("run", {
      type: "mission-started",
      startedMissionId: "00000000-0000-4000-8000-000000000001",
    });

    append("run", { type: "notice", level: "error", text: "The provider failed once." });
    append("run", { type: "message-start", messageId: "done", role: "assistant", sent: true });
    append("run", { type: "message-delta", messageId: "done", text: "The hinge is fixed." });
    append("run", { type: "message-end", messageId: "done" });

    expect(
      projectThread(events).entries.map((entry) =>
        entry.kind === "activity"
          ? entry.steps.map((step) => (step.kind === "entry" ? `${step.entry.kind}` : step.kind))
          : entry.kind,
      ),
    ).toEqual([
      "message",
      "notice",
      ["notice", "delegation", "tool", "started-mission"],
      "message",
      [],
    ]);
  });
});

describe("thread message metadata", () => {
  test("each message carries the time its message-start was recorded", () => {
    const events: ThreadEvent[] = [
      {
        missionId: "mission",
        runId: "run",
        sequence: 1,
        createdAt: "2026-10-06T14:32:00.000Z",
        type: "message-start",
        messageId: "prompt",
        role: "user",
      },
      {
        missionId: "mission",
        runId: "run",
        sequence: 2,
        createdAt: "2026-10-06T14:32:01.000Z",
        type: "message-delta",
        messageId: "prompt",
        text: "Where is the flour?",
      },
      {
        missionId: "mission",
        runId: "run",
        sequence: 3,
        createdAt: "2026-10-06T14:32:05.000Z",
        type: "message-start",
        messageId: "answer",
        role: "assistant",
      },
      {
        missionId: "mission",
        runId: "run",
        sequence: 4,
        createdAt: "2026-10-06T14:32:09.000Z",
        type: "message-delta",
        messageId: "answer",
        text: "On the top shelf.",
      },
    ];

    expect(
      projectThread(events).entries.flatMap((entry) =>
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
      mission: "Look around",
      tools: [],
    });

    message("dropped", "dropped-answer", "Dropped answer.");
    append("dropped", { type: "run-status", status: "failed", message: "Broke." });

    append("dropped", { type: "thread-rewound", runIds: ["dropped", "child"] });

    const projection = projectThread(events);

    expect(
      projection.entries.map((entry) => (entry.kind === "message" ? entry.text : entry.kind)),
    ).toEqual(["First", "Kept answer."]);

    expect(projection.status).toBe("completed");
    expect(projection.statusMessage).toBeNull();
  });
});

describe("Auto effort in the thread", () => {
  test("each pick and change is a step of the run's agent activity, in order beside its thinking and tools", () => {
    const { events, append, message } = history();
    const failedTool = (callId: string) =>
      append("run", {
        type: "tool-activity",
        callId,
        toolName: "bash",
        status: "failed",
        operation: { command: "bun test" },
      });

    append("run", { type: "message-start", messageId: "user", role: "user" });
    append("run", { type: "message-delta", messageId: "user", text: "Fix the flaky test." });
    append("run", { type: "message-end", messageId: "user" });
    append("run", { type: "effort-changed", effort: "medium", previous: null, reason: "initial" });
    append("run", { type: "run-status", status: "running", message: null });
    append("run", { type: "thinking-delta", text: "The failure only shows under load." });
    failedTool("a");
    failedTool("b");
    failedTool("c");
    append("run", {
      type: "effort-changed",
      effort: "xhigh",
      previous: "medium",
      reason: "tool-failures",
    });

    message("run", "reply", "Found the race.");
    append("run", { type: "message-end", messageId: "reply" });
    append("run", { type: "run-status", status: "completed", message: null });

    const { entries } = projectThread(events);

    expect(entries.map((entry) => entry.kind)).toEqual(["message", "activity", "message"]);

    const activity = entries[1];

    expect(activity?.kind === "activity" && activity.steps.map((step) => step.kind)).toEqual([
      "effort",
      "thinking",
      "tool",
      "tool",
      "tool",
      "effort",
    ]);

    expect(
      activity?.kind === "activity" &&
        activity.steps.flatMap((step) => (step.kind === "effort" ? [effortStepText(step)] : [])),
    ).toEqual([
      "Auto chose Medium effort.",
      "Auto raised effort from Medium to Extra high after repeated tool failures.",
    ]);
  });

  test("a steer's effort change words the direction and the cause", () => {
    const step = { kind: "effort", id: "s" } as const;

    expect([
      effortStepText({ ...step, effort: "low", previous: "high", reason: "steer" }),
      effortStepText({ ...step, effort: "high", previous: "medium", reason: "steer" }),
      effortStepText({ ...step, effort: "high", previous: null, reason: "steer" }),
      effortStepText({ ...step, effort: "low", previous: "xhigh", reason: "tool-failures" }),
      effortStepText({
        ...step,
        effort: "high",
        previous: "low",
        reason: "agent",
        note: "The race needs a deeper look.",
      }),
      effortStepText({ ...step, effort: "low", previous: "high", reason: "agent" }),
      effortStepText({ ...step, effort: "high", previous: null, reason: "agent" }),
    ]).toEqual([
      "Auto lowered effort from High to Low for your latest message.",
      "Auto raised effort from Medium to High for your latest message.",
      "Auto set effort to High for your latest message.",
      "Auto lowered effort from Extra high to Low after repeated tool failures.",
      "Auto raised effort from Low to High at the agent's request: The race needs a deeper look.",
      "Auto lowered effort from High to Low at the agent's request.",
      "The agent set effort to High.",
    ]);
  });

  test("a delegated run lists its own effort changes and leaves the parent's activity untouched", () => {
    const { events, append } = history();

    append("parent", { type: "message-start", messageId: "user", role: "user" });
    append("parent", {
      type: "effort-changed",
      effort: "medium",
      previous: null,
      reason: "initial",
    });

    append("child", {
      type: "run-started",
      parentRunId: "6f1c1f9e-2d7a-4c41-9a51-0d2b5f3c8e11",
      mission: "Count the jars.",
      tools: ["Read"],
    });

    append("child", { type: "effort-changed", effort: "high", previous: null, reason: "agent" });
    append("child", {
      type: "effort-changed",
      effort: "xhigh",
      previous: "high",
      reason: "tool-failures",
    });

    const { entries } = projectThread(events);
    const delegation = entries.find((entry) => entry.kind === "delegation");
    const activity = entries.find((entry) => entry.kind === "activity");

    expect(
      delegation?.kind === "delegation" &&
        delegation.efforts.map((change) => effortStepText(change)),
    ).toEqual([
      "The agent set effort to High.",
      "Auto raised effort from High to Extra high after repeated tool failures.",
    ]);

    expect(activity?.kind === "activity" && activity.steps.map((step) => step.kind)).toEqual([
      "effort",
    ]);
  });
});

describe("agents in the chat", () => {
  const dev = { botId: "dev", name: "Dev" };
  const reviewer = { botId: "reviewer", name: "Reviewer" };

  test("a mentioned agent's reply is its own message and activity, attributed to it, beside Chef's reply", () => {
    const { events, append, message } = history();

    append("root", { type: "message-start", messageId: "prompt", role: "user" });
    append("root", { type: "message-delta", messageId: "prompt", text: "@Chef @Dev check it" });
    append("root", { type: "run-status", status: "running", message: null });
    append("reply", {
      type: "run-started",
      parentRunId: "root",
      mission: "@Chef @Dev check it",
      tools: [],
      kind: "reply",
      agent: dev,
    });

    append("reply", {
      type: "tool-activity",
      callId: "read",
      toolName: "Read",
      status: "completed",
      operation: { path: "src/app.ts" },
    });

    append("reply", {
      type: "message-start",
      messageId: "dev-answer",
      role: "assistant",
      author: { type: "bot", ...dev },
    });

    append("reply", { type: "message-delta", messageId: "dev-answer", text: "Looks good." });
    message("root", "chef-answer", "Chef agrees.");
    append("reply", { type: "message-end", messageId: "dev-answer" });
    append("reply", { type: "run-status", status: "completed", message: null });

    const projection = projectThread(events);

    expect(projection.agents).toBe(true);
    expect(projection.status).toBe("running");

    expect(
      projection.entries.flatMap((entry): unknown[][] =>
        entry.kind === "message"
          ? [[entry.text, entry.author.type, entry.rootRunId, entry.agentReply, entry.complete]]
          : entry.kind === "activity"
            ? [["activity", entry.agent?.name, entry.tools.length]]
            : [[entry.kind]],
      ),
    ).toEqual([
      ["@Chef @Dev check it", "person", "root", false, false],
      ["activity", "Dev", 1],
      ["Looks good.", "bot", "root", true, true],
      ["Chef agrees.", "assistant", "root", false, false],
    ]);
  });

  test("thinking of agents working at once keeps its place: each agent's leads its own message, and a mentioned agent's sits above the conversation's agent's", () => {
    const { events, append } = history();
    const work = (runId: string, callId: string) =>
      append(runId, {
        type: "tool-activity",
        callId,
        toolName: "Read",
        status: "completed",
        operation: { path: "src/app.ts" },
      });

    const order = () =>
      projectThread(events).entries.map((entry) =>
        entry.kind === "activity"
          ? `${entry.agent?.name ?? "Chef"} thinking`
          : entry.kind === "message"
            ? entry.text
            : entry.kind,
      );

    append("root", { type: "message-start", messageId: "prompt", role: "user" });
    append("root", { type: "message-delta", messageId: "prompt", text: "@Dev check it" });
    append("root", { type: "run-status", status: "running", message: null });
    work("root", "root-read");
    append("reply", {
      type: "run-started",
      parentRunId: "root",
      mission: "@Dev check it",
      tools: [],
      kind: "reply",
      agent: dev,
    });

    work("reply", "dev-read");

    expect(order()).toEqual(["@Dev check it", "Dev thinking", "Chef thinking"]);

    append("root", { type: "message-start", messageId: "sent", role: "assistant", sent: true });
    append("root", { type: "message-delta", messageId: "sent", text: "Dev is on it." });
    append("root", { type: "message-end", messageId: "sent" });

    expect(order()).toEqual([
      "@Dev check it",
      "Chef thinking",
      "Dev is on it.",
      "Dev thinking",
      "Chef thinking",
    ]);

    append("reply", { type: "run-status", status: "completed", message: null });
    append("root", { type: "run-status", status: "completed", message: null });

    expect(order()).toEqual(["@Dev check it", "Dev thinking", "Chef thinking", "Dev is on it."]);
  });

  test("an agent consult from an older thread stays hidden, and a failed reply says which agent failed", () => {
    const { events, append } = history();

    append("root", { type: "run-status", status: "running", message: null });
    append("reply", {
      type: "run-started",
      parentRunId: "root",
      mission: "@Dev ship it",
      tools: [],
      kind: "reply",
      agent: dev,
    });

    append("consult", {
      type: "run-started",
      parentRunId: "root",
      mission: "Is the migration safe?",
      tools: [],
      kind: "consult",
      agent: reviewer,
      requestedBy: dev,
    });

    append("consult", {
      type: "message-start",
      messageId: "review",
      role: "assistant",
      author: { type: "bot", ...reviewer },
    });

    append("consult", {
      type: "message-delta",
      messageId: "review",
      text: "Yes, it's reversible.",
    });

    append("consult", { type: "run-status", status: "completed", message: null });
    append("reply", { type: "run-status", status: "failed", message: "Model unavailable." });

    const { entries } = projectThread(events);

    expect(entries.some((entry) => entry.kind === "delegation")).toBe(false);
    expect(entries.some((entry) => entry.kind === "message")).toBe(false);
    expect(
      entries.flatMap((entry) => (entry.kind === "notice" ? [[entry.level, entry.text]] : [])),
    ).toEqual([["error", "Dev couldn't finish: Model unavailable."]]);
  });
});

describe("owner changes", () => {
  const lead = { botId: "lead", name: "Lead" };
  const dev = { botId: "dev", name: "Dev" };

  test("a question names the agent asking it: a mentioned agent, Chef while its turn outlives a hand-off, or else the owner", () => {
    const { events, append } = history();
    const ask = (runId: string) =>
      append(runId, {
        type: "approval-requested",
        approvalId: runId,
        toolName: "ask_user_question",
        input: "{}",
      });

    append("chef-turn", { type: "run-status", status: "running", message: null });
    append("reply", {
      type: "run-started",
      parentRunId: "chef-turn",
      mission: "@Lead check it",
      tools: [],
      kind: "reply",
      agent: lead,
    });

    ask("reply");

    append("hand-off", {
      type: "owner-changed",
      author: { type: "person", name: null },
      changedMissionId: "mission",
      from: null,
      to: dev,
    });

    ask("chef-turn");
    ask("dev-turn");

    expect(projectThread(events).approvals.map(({ runId, asker }) => [runId, asker])).toEqual([
      ["reply", lead],
      ["chef-turn", "assistant"],
      ["dev-turn", "current-owner"],
    ]);
  });

  test("a hand-off is a row in the conversation, each turn's activity names the agent who answered it, and the new owner's turn opens without a message of its own", () => {
    const { events, append } = history();

    append("lead-turn", { type: "message-start", messageId: "prompt", role: "user" });
    append("lead-turn", { type: "message-delta", messageId: "prompt", text: "Oil the hinge" });
    append("lead-turn", { type: "run-status", status: "running", message: null });
    append("lead-turn", {
      type: "tool-activity",
      callId: "oil",
      toolName: "bash",
      status: "completed",
      operation: { command: "oil hinge" },
    });

    append("hand-off", {
      type: "owner-changed",
      author: { type: "bot", ...lead },
      changedMissionId: "mission",
      from: lead,
      to: dev,
      note: "Test the door.",
    });

    append("lead-turn", {
      type: "message-start",
      messageId: "lead-answer",
      role: "assistant",
      author: { type: "bot", ...lead },
    });

    append("lead-turn", { type: "message-delta", messageId: "lead-answer", text: "Handed off." });
    append("lead-turn", { type: "run-status", status: "completed", message: null });
    append("dev-turn", { type: "run-status", status: "running", message: null });
    append("dev-turn", {
      type: "tool-activity",
      callId: "test",
      toolName: "bash",
      status: "completed",
      operation: { command: "test door" },
    });

    append("dev-turn", { type: "message-start", messageId: "steer", role: "user" });
    append("dev-turn", { type: "message-delta", messageId: "steer", text: "And the lock?" });
    append("dev-turn", {
      type: "message-start",
      messageId: "dev-answer",
      role: "assistant",
      author: { type: "bot", ...dev },
    });

    append("dev-turn", { type: "message-delta", messageId: "dev-answer", text: "Both work." });

    expect(
      projectThread(events).entries.map((entry) =>
        entry.kind === "message"
          ? [entry.text, entry.steered]
          : entry.kind === "activity"
            ? ["activity", entry.agent?.name ?? null]
            : entry.kind === "owner-changed"
              ? [entry.kind, entry.author.type, entry.from?.name, entry.to?.name, entry.note]
              : [entry.kind],
      ),
    ).toEqual([
      ["Oil the hinge", false],
      ["owner-changed", "bot", "Lead", "Dev", "Test the door."],
      ["activity", "Lead"],
      ["Handed off.", false],
      ["activity", "Dev"],
      ["And the lock?", true],
      ["Both work.", false],
    ]);
  });
});

describe("streamed thread history", () => {
  test("merging each stream's consecutive deltas projects the same thread as replaying every chunk", () => {
    const events: ThreadEvent[] = [];
    const append = (runId: string, body: EventBody) =>
      events.push({
        missionId: "mission",
        runId,
        sequence: events.length + 1,
        createdAt: new Date(Date.UTC(2026, 9, 6, 0, 0, events.length)).toISOString(),
        ...body,
      });

    const chunks = (count: number, send: (index: number) => void) =>
      Array.from({ length: count }, (_, index) => send(index));

    append("run", { type: "message-start", messageId: "prompt", role: "user" });
    append("run", { type: "message-delta", messageId: "prompt", text: "Ship the release." });
    append("run", { type: "run-status", status: "running", message: null });
    chunks(5, (index) => append("run", { type: "thinking-delta", text: `thought ${index} ` }));
    append("run", { type: "message-start", messageId: "notes", role: "assistant" });
    chunks(4, (index) =>
      append("run", { type: "message-delta", messageId: "notes", text: `note ${index} ` }),
    );

    append("run", {
      type: "tool-activity",
      callId: "read",
      toolName: "Read",
      status: "running",
      operation: { path: "/workspace/a.ts" },
    });

    chunks(3, (index) => append("run", { type: "thinking-delta", text: `again ${index} ` }));
    append("run", {
      type: "tool-activity",
      callId: "read",
      toolName: "Read",
      status: "completed",
      operation: { path: "/workspace/a.ts" },
    });

    append("child", {
      type: "run-started",
      parentRunId: "run",
      mission: "Check the changelog.",
      tools: ["Read"],
    });

    append("run", { type: "interface-started", callId: "chart", title: "Chart" });
    chunks(6, (index) => {
      append("run", { type: "interface-delta", callId: "chart", text: `<p>${index}</p>` });

      if (index % 2 === 0)
        append("child", { type: "message-delta", messageId: "child-answer", text: `${index} ` });
    });

    append("run", { type: "message-start", messageId: "answer", role: "assistant" });
    chunks(8, (index) =>
      append("run", { type: "message-delta", messageId: "answer", text: `word${index} ` }),
    );

    append("run", { type: "message-end", messageId: "answer" });
    append("run", { type: "run-status", status: "completed", message: null });

    const compacted: ThreadEvent[] = [];

    for (const [index, event] of events.entries()) {
      appendThreadEvent(compacted, event);

      expect(projectThread(compacted)).toEqual(projectThread(events.slice(0, index + 1)));
    }

    expect(
      compacted.filter((event) => event.type === "message-delta" && event.messageId === "answer"),
    ).toHaveLength(2);
  });

  test("a tool call's updates keep only the latest input and output, and project the same thread", () => {
    const { events, append } = history();
    const update = (
      runId: string,
      callId: string,
      status: "running" | "completed",
      output?: string,
    ) =>
      append(runId, {
        type: "tool-activity",
        callId,
        toolName: "bash",
        status,
        operation: { command: callId },
        input: `{"command":"${callId}"}`,
        output,
      });

    append("run", { type: "run-status", status: "running", message: null });
    update("run", "stir", "running");
    update("run", "taste", "running");
    update("run", "stir", "running", "one lap");
    update("other", "stir", "running", "another pot");
    update("run", "stir", "completed", "one lap, two laps");
    append("run", { type: "run-status", status: "completed", message: null });

    const compacted: ThreadEvent[] = [];

    for (const [index, event] of events.entries()) {
      appendThreadEvent(compacted, event);

      expect(projectThread(compacted)).toEqual(projectThread(events.slice(0, index + 1)));
    }

    expect(
      compacted.flatMap((event) =>
        event.type === "tool-activity" && event.input !== undefined
          ? [[event.runId, event.callId, event.output]]
          : [],
      ),
    ).toEqual([
      ["run", "taste", undefined],
      ["other", "stir", "another pot"],
      ["run", "stir", "one lap, two laps"],
    ]);
  });
});

describe("reactions", () => {
  const messageId = "answer";

  function withReaction() {
    const thread = history();

    thread.message("first", messageId, "Shall I open it?");
    thread.append("first", { type: "message-end", messageId });
    thread.append("first", { type: "run-status", status: "completed", message: null });
    thread.append("second", {
      type: "message-start",
      messageId: "reaction",
      role: "user",
      context: { mentions: [], attachments: [], reaction: { messageId, emoji: "👍" } },
    });

    thread.append("second", { type: "message-delta", messageId: "reaction", text: "I reacted" });
    thread.append("second", { type: "message-end", messageId: "reaction" });
    thread.message("second", "next", "Opening it.");

    return thread;
  }

  const messages = (events: ReadonlyArray<ThreadEvent>) =>
    projectThread(events).entries.flatMap((entry) =>
      entry.kind === "message" ? [[entry.text, entry.reactions]] : [],
    );

  test("shows on its message instead of as a message, until it is taken back", () => {
    const { events, append } = withReaction();

    expect(messages(events)).toEqual([
      ["Shall I open it?", ["👍"]],
      ["Opening it.", []],
    ]);

    append("second", { type: "reaction-removed", messageId, emoji: "👍" });

    expect(messages(events)[0]).toEqual(["Shall I open it?", []]);
  });

  test("goes with the runs a rewind drops", () => {
    const { events, append } = withReaction();

    append("third", { type: "thread-rewound", runIds: ["second"] });

    expect(messages(events)).toEqual([["Shall I open it?", []]]);
  });

  test("reads as text while its message isn't loaded", () => {
    expect(messages(withReaction().events.slice(4))[0]).toEqual(["I reacted", []]);
  });
});
