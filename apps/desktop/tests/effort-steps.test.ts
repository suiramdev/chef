/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { ThreadEvent } from "@chef/domain";
import { Schema } from "effect";

import { effortStepText } from "../src/renderer/pages/mission/model/effort-step";
import { projectThread } from "../src/renderer/pages/mission/model/thread-projection";

type Body = ThreadEvent extends infer Event
  ? Event extends ThreadEvent
    ? Omit<Event, "missionId" | "runId" | "sequence" | "createdAt">
    : never
  : never;

const missionId = "9b2c7ce5-6a28-4f50-b011-10090a450e0f";
const runId = "6f1c1f9e-2d7a-4c41-9a51-0d2b5f3c8e11";
const userId = "0b0c4b7e-3f2a-4a53-8f59-6a8e8f3d2c10";
const replyId = "1c3e5a7b-9d2f-4e61-8a73-5b4c3d2e1f00";

function history(...bodies: Body[]): ThreadEvent[] {
  return bodies.map((body, index) =>
    Schema.decodeUnknownSync(ThreadEvent)({
      ...body,
      missionId,
      runId,
      sequence: index + 1,
      createdAt: new Date(0).toISOString(),
    }),
  );
}

const failedTool = (callId: string): Body => ({
  type: "tool-activity",
  callId,
  toolName: "bash",
  status: "failed",
  operation: { command: "bun test" },
});

describe("Auto effort in the thread", () => {
  test("each pick and change is a step of the run's agent activity, in order beside its thinking and tools", () => {
    const { entries } = projectThread(
      history(
        { type: "message-start", messageId: userId, role: "user" },
        { type: "message-delta", messageId: userId, text: "Fix the flaky scheduler test." },
        { type: "message-end", messageId: userId },
        { type: "effort-changed", effort: "medium", previous: null, reason: "initial" },
        { type: "run-status", status: "running", message: null },
        { type: "thinking-delta", text: "The failure only shows under load." },
        failedTool("a"),
        failedTool("b"),
        failedTool("c"),
        { type: "effort-changed", effort: "xhigh", previous: "medium", reason: "tool-failures" },
        { type: "message-start", messageId: replyId, role: "assistant" },
        { type: "message-delta", messageId: replyId, text: "Found the race." },
        { type: "message-end", messageId: replyId },
        { type: "run-status", status: "completed", message: null },
      ),
    );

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
    ]).toEqual([
      "Auto lowered effort from High to Low for your latest message.",
      "Auto raised effort from Medium to High for your latest message.",
      "Auto set effort to High for your latest message.",
      "Auto lowered effort from Extra high to Low after repeated tool failures.",
    ]);
  });
});
