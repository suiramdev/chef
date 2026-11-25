/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ThreadEvent, EngineCapabilities } from "@chef/domain";

import { rewindBlocker } from "../src/renderer/pages/mission/model/rewind";
import { projectThread } from "../src/renderer/pages/mission/model/thread-projection";

const capabilities = (rewind: boolean): EngineCapabilities => ({
  session: { resume: true, rewind },
  turns: { interrupt: true, steer: true, queue: true },
  streaming: { text: true, reasoning: true },
  approvals: { command: true, fileEdit: true, questions: true },
  options: { modelSelection: true, effort: true },
  usage: { tokens: true },
  tools: { delegation: true, structuredOutput: true, images: true, restrictTools: true },
});

const messages: ReadonlyArray<readonly [string, string, "user" | "assistant"]> = [
  ["first", "first-prompt", "user"],
  ["first", "first-answer", "assistant"],
  ["second", "second-prompt", "user"],
  ["second", "second-answer", "assistant"],
];

const events: ThreadEvent[] = messages.flatMap(([runId, messageId, role], index) => [
  {
    missionId: "mission",
    runId,
    sequence: index * 2 + 1,
    createdAt: "2026-10-06",
    type: "message-start",
    messageId,
    role,
  },
  {
    missionId: "mission",
    runId,
    sequence: index * 2 + 2,
    createdAt: "2026-10-06",
    type: "message-delta",
    messageId,
    text: messageId,
  },
]);

const { entries } = projectThread(events);
const idle = { entries, active: false, connected: true };

describe("message rewind gating", () => {
  test("a harness without the rewind capability can't rewind", () => {
    expect(
      rewindBlocker({ capabilities: capabilities(false) }, idle, {
        role: "user",
        rootRunId: "first",
        agentReply: false,
      }),
    ).toBe("This harness doesn't support rewinding");
  });

  test("an active run or a lost connection blocks rewinding", () => {
    const account = { capabilities: capabilities(true) };
    const prompt = { role: "user" as const, rootRunId: "first", agentReply: false };

    expect(rewindBlocker(account, { ...idle, active: true }, prompt)).toBe(
      "Wait for the agent to finish or stop it to rewind",
    );

    expect(rewindBlocker(account, { ...idle, connected: false }, prompt)).toBe(
      "Reconnect to the local service to rewind",
    );
  });

  test("every prompt and every earlier response can rewind, the latest response can't", () => {
    const account = { capabilities: capabilities(true) };

    expect(
      entries.flatMap((entry) =>
        entry.kind === "message" ? [[entry.id, rewindBlocker(account, idle, entry)]] : [],
      ),
    ).toEqual([
      ["first-prompt", null],
      ["first-answer", null],
      ["second-prompt", null],
      ["second-answer", "Nothing follows this response to rewind"],
    ]);
  });

  test("an agent's reply rewinds from the message that addressed it, and doesn't count as following that message's answers", () => {
    const account = { capabilities: capabilities(true) };
    const agent = { botId: "bot", name: "Dev" };
    const addressed: ThreadEvent[] = [
      ...events,
      {
        missionId: "mission",
        runId: "reply",
        sequence: 9,
        createdAt: "2026-10-06",
        type: "run-started",
        parentRunId: "second",
        mission: "second-prompt",
        tools: [],
        kind: "reply",
        agent,
      },
      {
        missionId: "mission",
        runId: "reply",
        sequence: 10,
        createdAt: "2026-10-06",
        type: "message-start",
        messageId: "dev-answer",
        role: "assistant",
        author: { type: "bot", ...agent },
      },
      {
        missionId: "mission",
        runId: "reply",
        sequence: 11,
        createdAt: "2026-10-06",
        type: "message-delta",
        messageId: "dev-answer",
        text: "dev-answer",
      },
    ];

    const projected = projectThread(addressed).entries;

    expect(
      projected.flatMap((entry) =>
        entry.kind === "message"
          ? [[entry.id, rewindBlocker(account, { ...idle, entries: projected }, entry)]]
          : [],
      ),
    ).toEqual([
      ["first-prompt", null],
      ["first-answer", null],
      ["second-prompt", null],
      ["second-answer", "Nothing follows this response to rewind"],
      ["dev-answer", "Rewind from the message that addressed this agent instead"],
    ]);
  });
});
