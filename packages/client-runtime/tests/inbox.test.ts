import { expect, test } from "bun:test";

import {
  type InboxSnapshot,
  inboxItems,
  inboxQueue,
  inboxTitle,
  requestTitle,
} from "../src/inbox.ts";

const at = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`;

const mission = (id: string, changes: Partial<InboxSnapshot["missions"][number]> = {}) => ({
  id,
  projectId: null,
  archivedAt: null,
  lastActivityAt: at(0),
  lastReadAt: null,
  parentMissionId: null,
  startedFrom: null,
  ...changes,
});

const thread = (id: string, changes: Partial<InboxSnapshot["threads"][number]> = {}) => ({
  id,
  missionId: id,
  botId: null,
  createdAt: at(0),
  lastActivityAt: at(0),
  lastReadAt: null,
  lastEndedRun: { status: "completed" as const, endedAt: at(0) },
  ...changes,
});

const approval = (missionId: string, approvalId: string, requestedAt: string) => ({
  missionId,
  threadId: missionId,
  approvalId,
  toolName: "Bash",
  input: "{}",
  requestedAt,
});

const snapshot = (changes: Partial<InboxSnapshot>): InboxSnapshot => ({
  projects: [],
  missions: [],
  bots: [],
  threads: [],
  activity: [],
  chatActivity: [],
  waitingApprovals: [],
  ...changes,
});

const ids = (local: InboxSnapshot, ...remote: InboxSnapshot[]) =>
  inboxItems(
    { id: "local", snapshot: local },
    remote.map((item, index) => ({ id: `server-${index}`, snapshot: item })),
  ).map(({ id }) => id);

test("puts blocked agents before finished work, longest wait first, across servers", () => {
  const local = snapshot({
    missions: [mission("asks"), mission("done")],
    threads: [
      thread("asks"),
      thread("done", { lastEndedRun: { status: "completed", endedAt: at(1) } }),
    ],
    activity: [{ missionId: "asks", threadId: "asks", status: "awaiting-approval" }],
    waitingApprovals: [approval("asks", "late", at(9)), approval("asks", "early", at(4))],
  });

  const remote = snapshot({
    missions: [mission("remote")],
    waitingApprovals: [approval("remote", "middle", at(6))],
  });

  expect(ids(local, remote)).toEqual(["asks:early", "remote:middle", "asks:late", `done@${at(1)}`]);
});

test("leaves out finished work that is read, running, never run, archived or started by an agent", () => {
  const missions = [
    mission("unread"),
    mission("read"),
    mission("running"),
    mission("never ran"),
    mission("archived", { archivedAt: at(1) }),
    mission("child", { parentMissionId: "unread" }),
    mission("from a chat", { startedFrom: { type: "agent-chat", botId: "dev" } }),
  ];

  const local = snapshot({
    missions,
    threads: missions.map(({ id }) =>
      thread(id, {
        lastReadAt: id === "read" ? at(0) : null,
        lastEndedRun: id === "never ran" ? null : { status: "completed", endedAt: at(0) },
      }),
    ),
    activity: [{ missionId: "running", threadId: "running", status: "running" }],
    waitingApprovals: [approval("child", "ask", at(1)), approval("archived", "ask", at(1))],
  });

  expect(ids(local)).toEqual(["child:ask", `unread@${at(0)}`]);
});

test("lists agent chats that wait for approval or have an unread reply", () => {
  const local = snapshot({
    bots: ["asks", "replied", "read", "archived"].map((id) => ({
      id,
      archivedAt: id === "archived" ? at(1) : null,
    })),
    threads: ["asks", "replied", "read", "archived"].map((botId) =>
      thread(`${botId} chat`, {
        missionId: null,
        botId,
        lastReadAt: botId === "read" ? at(0) : null,
      }),
    ),
    chatActivity: [{ botId: "asks", threadId: "asks chat", status: "awaiting-approval" }],
  });

  expect(ids(local)).toEqual(["asks chat:waiting", `replied chat@${at(0)}`]);
});

test("moves skipped items to the end, in the order they were skipped", () => {
  const items = inboxItems(
    {
      id: "local",
      snapshot: snapshot({
        missions: [mission("a")],
        waitingApprovals: ["1", "2", "3"].map((id) => approval("a", id, at(Number(id)))),
      }),
    },
    [],
  );

  expect(inboxQueue(items, ["a:2", "a:1", "gone"]).map(({ id }) => id)).toEqual([
    "a:3",
    "a:2",
    "a:1",
  ]);
});

test("titles say what is needed", () => {
  const question = { question: "Which fix?", options: [], multiSelect: false };
  const field = { name: "API_KEY", label: "API key", saved: false };

  expect(requestTitle("Dev", { toolName: "Bash" })).toBe("Dev wants to run a command");
  expect(requestTitle("Dev", { toolName: "Deploy" })).toBe("Dev wants to use Deploy");
  expect(requestTitle("Dev", { toolName: "ask", questions: [question] })).toBe("Which fix?");
  expect(requestTitle("Dev", { toolName: "ask", questions: [question, question] })).toBe(
    "Dev has 2 questions",
  );

  expect(
    requestTitle("Dev", { toolName: "ask", credentials: { reason: "", fields: [field] } }),
  ).toBe("Dev needs a credential");

  expect(requestTitle(null, { toolName: "Bash" })).toBe("Wants to run a command");

  const failed = inboxItems(
    {
      id: "local",
      snapshot: snapshot({
        missions: [mission("a")],
        threads: [thread("a", { lastEndedRun: { status: "interrupted", endedAt: at(0) } })],
      }),
    },
    [],
  );

  expect(failed.map((item) => inboxTitle("Dev", item))).toEqual(["Dev couldn’t finish"]);
  expect(failed.map((item) => inboxTitle(null, item))).toEqual(["Couldn’t finish"]);
});

test("a run that ends after a reply is a new item", () => {
  const ended = (minute: number) =>
    ids(
      snapshot({
        missions: [mission("a")],
        threads: [thread("a", { lastEndedRun: { status: "completed", endedAt: at(minute) } })],
      }),
    );

  expect(ended(1)).not.toEqual(ended(2));
});
