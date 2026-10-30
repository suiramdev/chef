/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ConversationEvent, EngineCapabilities } from "@chef/domain";

import { projectConversation } from "../src/renderer/pages/thread/model/conversation-projection";
import { rewindBlocker } from "../src/renderer/pages/thread/model/rewind";

const capabilities = (rewind: boolean): EngineCapabilities => ({
  session: {
    resume: true,
    resumeRequiresCwd: true,
    fork: false,
    rewind,
    list: false,
    process: "per-turn",
  },
  turns: { interrupt: true, steer: false, queue: false },
  streaming: { text: true, reasoning: true, toolInput: true },
  approvals: {
    enforcement: "native",
    command: true,
    fileEdit: true,
    questions: true,
    planMode: true,
  },
  options: { modelSelection: true, effort: true, fastMode: true, autoCompactWindow: true },
  usage: { tokens: true, cost: "engine", quotaWindows: true },
  tools: { mcpInjection: true, structuredOutput: true, images: true, restrictTools: true },
});

const messages: ReadonlyArray<readonly [string, string, "user" | "assistant"]> = [
  ["first", "first-prompt", "user"],
  ["first", "first-answer", "assistant"],
  ["second", "second-prompt", "user"],
  ["second", "second-answer", "assistant"],
];

const events: ConversationEvent[] = messages.flatMap(([runId, messageId, role], index) => [
  {
    threadId: "thread",
    runId,
    sequence: index * 2 + 1,
    createdAt: "2026-10-06",
    type: "message-start",
    messageId,
    role,
  },
  {
    threadId: "thread",
    runId,
    sequence: index * 2 + 2,
    createdAt: "2026-10-06",
    type: "message-delta",
    messageId,
    text: messageId,
  },
]);

const { entries } = projectConversation(events);
const idle = { entries, active: false, connected: true };

describe("message rewind gating", () => {
  test("a harness without the rewind capability can't rewind", () => {
    expect(
      rewindBlocker({ capabilities: capabilities(false) }, idle, {
        role: "user",
        runId: "first",
      }),
    ).toBe("This harness doesn't support rewinding");
  });

  test("an active run or a lost connection blocks rewinding", () => {
    const account = { capabilities: capabilities(true) };
    const prompt = { role: "user" as const, runId: "first" };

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
});
