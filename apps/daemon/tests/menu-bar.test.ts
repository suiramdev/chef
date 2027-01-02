import { describe, expect, test } from "bun:test";

import { menuBarStatus } from "../src/menu-bar/status";
import { runNodeDaemonFixture } from "./node-daemon";

const mission = (status: "running" | "awaiting-approval") => ({
  missionId: crypto.randomUUID(),
  threadId: crypto.randomUUID(),
  status,
});

describe("menu bar status", () => {
  test("says nothing runs, so quitting needs no warning", () => {
    expect(menuBarStatus({ activity: [], chatActivity: [], sessions: [] })).toEqual({
      summary: "No agents running",
      waiting: false,
      work: null,
    });
  });

  test("counts agents that wait apart from those that run, and warns about both", () => {
    expect(
      menuBarStatus({
        activity: [mission("running"), mission("running"), mission("awaiting-approval")],
        chatActivity: [],
        sessions: [],
      }),
    ).toEqual({
      summary: "2 agents running, 1 waiting for you",
      waiting: true,
      work: "3 active agents",
    });

    expect(
      menuBarStatus({ activity: [mission("awaiting-approval")], chatActivity: [], sessions: [] }),
    ).toMatchObject({ summary: "1 agent waiting for you", work: "1 active agent" });
  });
});

test.skipIf(process.platform !== "darwin")(
  "the menu bar item comes back when it dies, follows its setting, restarts the daemon in place and leaves with it",
  () => runNodeDaemonFixture("menu-bar"),
  90_000,
);
