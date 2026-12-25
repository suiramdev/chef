/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ThreadEvent } from "@chef/domain";

import { exchangeSummary, transcriptBlocks } from "../src/agent-exchange";
import { projectThread } from "../src/thread-projection";

type EventBody<Event = ThreadEvent> = Event extends ThreadEvent
  ? Omit<Event, "missionId" | "runId" | "sequence" | "createdAt">
  : never;

const lead = { botId: "lead", name: "Lead" };
const reviewer = { botId: "reviewer", name: "Reviewer" };
const dev = { botId: "dev", name: "Dev" };

function history() {
  const events: ThreadEvent[] = [];
  const append = (runId: string, body: EventBody) => {
    events.push({
      missionId: "mission",
      runId,
      sequence: events.length + 1,
      createdAt: "2026-10-06T10:42:00.000Z",
      ...body,
    });
  };

  const say = (
    runId: string,
    messageId: string,
    role: "user" | "assistant",
    text: string,
    author: Extract<EventBody, { type: "message-start" }>["author"],
  ) => {
    append(runId, { type: "message-start", messageId, role, author });
    append(runId, { type: "message-delta", messageId, text });
    append(runId, { type: "message-end", messageId });
  };

  return { events, append, say };
}

const names = {
  recipient: lead,
  mission: () => "Pantry",
  handOff: () => "Lead handed this mission to Dev",
};

function blocks(events: ReadonlyArray<ThreadEvent>) {
  return transcriptBlocks(projectThread(events).entries, () => null).map((block) =>
    block.kind === "exchange"
      ? ["exchange", exchangeSummary(block.exchange.items, names), block.exchange.items.length]
      : block.kind === "entry"
        ? [block.entry.kind, block.entry.kind === "message" ? block.entry.text : null]
        : [block.kind],
  );
}

describe("communication between agents", () => {
  test("consecutive agent messages, answers, hand-offs and reports fold into one exchange; the user's messages, the agent's replies and a loop stop stay out of it", () => {
    const { events, append, say } = history();

    say("user-turn", "prompt", "user", "Ask Reviewer about the hinge.", {
      type: "person",
      personId: null,
      name: null,
    });

    append("user-turn", {
      type: "agent-message",
      sender: lead,
      target: { type: "agent", ...reviewer },
      ask: true,
      text: "Is the hinge safe?",
    });

    append("user-turn", {
      type: "agent-message",
      sender: lead,
      target: { type: "agent", ...reviewer },
      ask: false,
      stopped: "repeat",
    });

    say("user-turn", "reply", "assistant", "I asked Reviewer.", { type: "bot", ...lead });
    append("user-turn", { type: "run-status", status: "completed", message: null });

    say("answer-turn", "answer", "user", "The hinge is safe.", { type: "bot", ...reviewer });
    append("hand-off", {
      type: "owner-changed",
      author: { type: "bot", ...dev },
      changedMissionId: "mission",
      from: lead,
      to: dev,
      note: "Take it.",
    });

    append("report-turn", {
      type: "message-start",
      messageId: "report",
      role: "user",
      author: { type: "chef" },
      context: {
        mentions: [],
        attachments: [],
        reports: [
          {
            reportId: "00000000-0000-4000-8000-000000000001",
            missionId: "pantry",
            name: "Pantry",
            kind: "done",
          },
        ],
      },
    });

    append("report-turn", { type: "message-delta", messageId: "report", text: "Pantry is done." });
    append("report-turn", { type: "message-end", messageId: "report" });
    say("answer-turn", "thanks", "assistant", "Thanks, Reviewer.", { type: "bot", ...lead });

    append("user-hand-off", {
      type: "owner-changed",
      author: { type: "person", personId: null, name: null },
      changedMissionId: "mission",
      from: dev,
      to: lead,
    });

    expect(blocks(events)).toEqual([
      ["message", "Ask Reviewer about the hinge."],
      ["exchange", "Lead asked Reviewer", 1],
      ["agent-message", null],
      ["message", "I asked Reviewer."],
      ["exchange", "3 updates between Reviewer, Lead, Dev and Chef", 3],
      ["message", "Thanks, Reviewer."],
      ["owner-changed", null],
    ]);
  });

  test("an exchange keeps its id as messages arrive, so an opened exchange stays open", () => {
    const { events, say } = history();

    say("first", "first", "user", "Hello Lead.", { type: "bot", ...reviewer });

    const before = transcriptBlocks(projectThread(events).entries, () => null);

    say("second", "second", "user", "One more thing.", { type: "bot", ...reviewer });

    const after = transcriptBlocks(projectThread(events).entries, () => null);
    const [first] = before;
    const [grown] = after;

    if (first?.kind !== "exchange" || grown?.kind !== "exchange")
      throw new Error("Expected an exchange");

    expect(grown.exchange.id).toBe(first.exchange.id);
    expect(exchangeSummary(grown.exchange.items, names)).toBe(
      "2 messages between Reviewer and Lead",
    );
  });
});
