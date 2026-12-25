/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { MissionActivity } from "@chef/domain";

import {
  attentionLog,
  attentionSignals,
  latestWakeUps,
  type AttentionMission,
  type ThreadReadState,
} from "../src/attention";

const mission = (id: string, at: string, readAt: string | null = at): AttentionMission => ({
  id,
  lastActivityAt: at,
  lastReadAt: readAt,
  archivedAt: null,
});

const statuses = (entries: Record<string, MissionActivity["status"]>) =>
  new Map(Object.entries(entries));

const running = statuses({ a: "running" });
const approving = statuses({ a: "awaiting-approval" });
const idle = statuses({});

describe("attentionSignals", () => {
  test("the first snapshot only seeds the log", () => {
    expect(attentionSignals(undefined, [mission("a", "t1")], [], approving, null)).toEqual([]);
  });

  test("entering awaiting-approval while running is an approval signal", () => {
    const before = attentionLog([mission("a", "t1")], running);

    expect(attentionSignals(before, [mission("a", "t1")], [], approving, null)).toEqual([
      { missionId: "a", reason: "approval" },
    ]);
  });

  test("an approval that was already pending does not fire again", () => {
    const before = attentionLog([mission("a", "t1")], approving);

    expect(attentionSignals(before, [mission("a", "t1")], [], approving, null)).toEqual([]);
  });

  test("a run that ends with new activity and stays unread is a finished signal", () => {
    const before = attentionLog([mission("a", "t1")], running);

    expect(attentionSignals(before, [mission("a", "t2", "t1")], [], idle, null)).toEqual([
      { missionId: "a", reason: "finished" },
    ]);
  });

  test("the mission the user is watching is never a signal", () => {
    const before = attentionLog([mission("a", "t1")], running);

    expect(attentionSignals(before, [mission("a", "t1")], [], approving, "a")).toEqual([]);
    expect(attentionSignals(before, [mission("a", "t2", "t1")], [], idle, "a")).toEqual([]);
  });

  test("a finished run the user already read stays quiet", () => {
    const before = attentionLog([mission("a", "t1")], running);

    expect(attentionSignals(before, [mission("a", "t2", "t2")], [], idle, null)).toEqual([]);
  });

  test("an archived mission stays quiet", () => {
    const before = attentionLog([mission("a", "t1")], running);

    expect(
      attentionSignals(before, [{ ...mission("a", "t2", "t1"), archivedAt: "t2" }], [], idle, null),
    ).toEqual([]);
  });

  test("a mission is unread through its threads", () => {
    const before = attentionLog([mission("a", "t1")], running);
    const thread = (lastReadAt: string): ThreadReadState => ({
      missionId: "a",
      lastActivityAt: "t2",
      lastReadAt,
    });

    expect(
      attentionSignals(before, [mission("a", "t2", "t2")], [thread("t1")], idle, null),
    ).toEqual([{ missionId: "a", reason: "finished" }]);

    expect(
      attentionSignals(before, [mission("a", "t2", "t1")], [thread("t2")], idle, null),
    ).toEqual([]);
  });

  test("a new pull request wake-up is a signal that says what changed, once", () => {
    const watch = (id: string, summary: string, createdAt: string) => ({
      missionId: "a",
      repositoryId: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b",
      status: "watching" as const,
      message: null,
      pullRequest: { number: 7, url: "https://github.com/octo/pantry/pull/7" },
      wakeUps: 1,
      lastWakeUp: { id, summary, createdAt },
    });

    const before = attentionLog([mission("a", "t1")], running);
    const woken = latestWakeUps([watch("w1", "CI failed on #7: test", "t2")]);

    expect(attentionSignals(before, [mission("a", "t1")], [], running, null, woken)).toEqual([
      { missionId: "a", reason: "pull-request", body: "CI failed on #7: test" },
    ]);

    const after = attentionLog([mission("a", "t1")], running, woken);

    expect(attentionSignals(after, [mission("a", "t1")], [], running, null, woken)).toEqual([]);
    expect(attentionSignals(before, [mission("a", "t1")], [], running, "a", woken)).toEqual([]);
  });
});
