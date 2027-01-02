/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import {
  activityLog,
  newApprovals,
  receivedUpdates,
  type MissionActivity,
  type ThreadReadState,
} from "../src/renderer/shared/lib/sound/updates";

const read = (id: string, at: string): MissionActivity => ({
  id,
  lastActivityAt: at,
  lastReadAt: at,
  archivedAt: null,
});

const replied = (id: string, at: string, readAt: string): MissionActivity => ({
  id,
  lastActivityAt: at,
  lastReadAt: readAt,
  archivedAt: null,
});

describe("receivedUpdates", () => {
  const before = activityLog([read("a", "t1"), read("b", "t1")]);

  test("the first snapshot only seeds the log, even with unread missions", () => {
    expect(receivedUpdates(undefined, [replied("a", "t2", "t1")], [], null)).toEqual([]);
  });

  test("a reply on a mission the user isn't watching is an update", () => {
    expect(receivedUpdates(before, [replied("a", "t2", "t1"), read("b", "t1")], [], null)).toEqual([
      "a",
    ]);
  });

  test("the mission on screen is never an update", () => {
    expect(receivedUpdates(before, [replied("a", "t2", "t1")], [], "a")).toEqual([]);
  });

  test("activity the user already read is not an update", () => {
    expect(receivedUpdates(before, [read("a", "t2")], [], null)).toEqual([]);
  });

  test("an agent mission is unread through its threads", () => {
    const thread = (lastReadAt: string): ThreadReadState => ({
      missionId: "a",
      lastActivityAt: "t2",
      lastReadAt,
    });

    expect(receivedUpdates(before, [read("a", "t2")], [thread("t1")], null)).toEqual(["a"]);
    expect(receivedUpdates(before, [replied("a", "t2", "t1")], [thread("t2")], null)).toEqual([]);
  });

  test("unchanged activity on an unread mission is not a new update", () => {
    const unread = activityLog([replied("a", "t2", "t1")]);

    expect(receivedUpdates(unread, [replied("a", "t2", "t1")], [], null)).toEqual([]);
  });

  test("missions the user just started and archived missions stay quiet", () => {
    expect(
      receivedUpdates(
        before,
        [
          { id: "new", lastActivityAt: "t2", lastReadAt: null, archivedAt: null },
          { ...replied("b", "t2", "t1"), archivedAt: "t2" },
        ],
        [],
        null,
      ),
    ).toEqual([]);
  });
});

test("only a request that wasn't already waiting asks for attention", () => {
  const waiting = [{ approvalId: "one" }];

  expect(newApprovals(undefined, waiting)).toBe(false);
  expect(newApprovals(new Set(["one"]), waiting)).toBe(false);
  expect(newApprovals(new Set(["one"]), [])).toBe(false);
  expect(newApprovals(new Set(["one"]), [...waiting, { approvalId: "two" }])).toBe(true);
});
