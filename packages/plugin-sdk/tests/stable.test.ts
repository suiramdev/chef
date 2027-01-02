import { expect, test } from "bun:test";

import { Bot, Mission, MissionActivity, Project, Thread } from "@chef/domain";
import { Schema } from "effect";

import type { Mission as PluginMission } from "../src/data";
import { pluginData, pluginMessage } from "../src/stable";

const project = "00000000-0000-4000-8000-000000000001";
const repository = "00000000-0000-4000-8000-000000000002";
const agent = "00000000-0000-4000-8000-000000000003";
const account = "00000000-0000-4000-8000-000000000004";
const waiting = "00000000-0000-4000-8000-000000000005";
const running = "00000000-0000-4000-8000-000000000006";
const archived = "00000000-0000-4000-8000-000000000007";

const mission = {
  id: waiting,
  projectId: project,
  harnessId: "chef",
  agentAccountId: account,
  model: null,
  effort: null,
  approvalMode: "auto",
  name: "Cook the rice",
  mode: "worktree",
  workspaces: [{ repositoryId: repository, branch: "feat/rice", workspacePath: "/work/rice" }],
  lastActivityAt: "2026-10-12T10:00:00.000Z",
  lastReadAt: "2026-10-12T09:00:00.000Z",
  archivedAt: null,
  parentMissionId: null,
  ownerBotId: agent,
  startedFrom: null,
};

const failed = { status: "failed", endedAt: "2026-10-12T09:30:00.000Z" };

const thread = (
  missionId: string,
  lastReadAt: string,
  lastEndedRun: { status: string; endedAt: string } | null = null,
  id = missionId,
) => ({
  id,
  missionId,
  botId: null,
  createdAt: "2026-10-12T08:00:00.000Z",
  lastActivityAt: "2026-10-12T10:00:00.000Z",
  lastReadAt,
  lastEndedRun,
});

const stored = Schema.decodeUnknownSync(
  Schema.Struct({
    missions: Schema.Array(Mission),
    projects: Schema.Array(Project),
    bots: Schema.Array(Bot),
    threads: Schema.Array(Thread),
    activity: Schema.Array(MissionActivity),
  }),
);

test("what Chef stores becomes the data plug-ins are promised", () => {
  const snapshot = stored({
    missions: [
      mission,
      { ...mission, id: running, projectId: null, ownerBotId: null, workspaces: [] },
      { ...mission, id: archived, archivedAt: "2026-10-12T11:00:00.000Z" },
    ],
    projects: [
      {
        id: project,
        name: "Kitchen",
        image: null,
        archivedAt: null,
        repositories: [
          {
            id: repository,
            name: "rice",
            repositoryPath: "/code/rice",
            remoteUrl: null,
            provider: null,
            owner: null,
            avatarUrl: null,
            baseBranch: null,
          },
        ],
      },
    ],
    bots: [
      {
        id: agent,
        name: "Sous",
        title: "Sous-chef",
        description: "Cooks.",
        instructions: "Cook.",
        image: null,
        avatar: null,
        harnessId: "chef",
        agentAccountId: null,
        model: null,
        effort: null,
        approvalMode: "auto",
        skills: { type: "all" },
        mcpServers: [],
        availability: { type: "everywhere" },
        position: 0,
        createdAt: "2026-10-12T08:00:00.000Z",
        archivedAt: null,
      },
    ],
    threads: [
      thread(waiting, "2026-10-12T09:00:00.000Z", failed),
      thread(running, "2026-10-12T10:00:00.000Z"),
      thread(archived, "2026-10-12T10:00:00.000Z"),
    ],
    activity: [
      { missionId: waiting, threadId: waiting, status: "awaiting-approval" },
      { missionId: running, threadId: running, status: "preparing" },
    ],
  });

  const rice: PluginMission = {
    id: waiting,
    serverId: "a1b2c3d4",
    name: "Cook the rice",
    projectId: project,
    agentId: agent,
    status: "waiting",
    preparing: false,
    lastRun: { result: "failed", endedAt: "2026-10-12T09:30:00.000Z" },
    unread: true,
    archived: false,
    lastActivityAt: "2026-10-12T10:00:00.000Z",
    workspaces: [{ repositoryId: repository, branch: "feat/rice", path: "/work/rice" }],
  };

  expect(pluginData("a1b2c3d4", snapshot)).toEqual({
    missions: [
      rice,
      {
        ...rice,
        id: running,
        projectId: null,
        agentId: null,
        status: "working",
        preparing: true,
        lastRun: null,
        unread: false,
        workspaces: [],
      },
      { ...rice, id: archived, status: "idle", lastRun: null, unread: false, archived: true },
    ],
    projects: [
      {
        id: project,
        serverId: "a1b2c3d4",
        name: "Kitchen",
        archived: false,
        repositories: [{ id: repository, name: "rice", path: "/code/rice" }],
      },
    ],
    agents: [
      {
        id: agent,
        serverId: "a1b2c3d4",
        name: "Sous",
        title: "Sous-chef",
        description: "Cooks.",
        archived: false,
      },
    ],
  });
});

test("a message keeps who wrote it and which server has it", () => {
  const sentBy = (author: Parameters<typeof pluginMessage>[1]["author"]) =>
    pluginMessage("a1b2c3d4", {
      messageId: waiting,
      author,
      text: "Rinse it first",
      createdAt: "2026-10-12T10:00:00.000Z",
    }).sentBy;

  expect(
    pluginMessage("a1b2c3d4", {
      messageId: waiting,
      author: { type: "person", personId: null, name: null },
      text: "Rinse it first",
      createdAt: "2026-10-12T10:00:00.000Z",
    }),
  ).toEqual({
    id: waiting,
    serverId: "a1b2c3d4",
    sentBy: { type: "user" },
    text: "Rinse it first",
    sentAt: "2026-10-12T10:00:00.000Z",
  });

  expect(sentBy({ type: "assistant" })).toEqual({ type: "agent", agentId: null });
  expect(sentBy({ type: "chef" })).toEqual({ type: "chef" });
});

const lastRunOf = (
  threads: ReadonlyArray<object>,
  activity: ReadonlyArray<object> = [],
  archivedAt: string | null = null,
): ReadonlyArray<unknown> | undefined => {
  const [found] = pluginData(
    "local",
    stored({ missions: [{ ...mission, archivedAt }], projects: [], bots: [], threads, activity }),
  ).missions;

  return found && [found.status, found.preparing, found.lastRun];
};

const read = "2026-10-12T10:00:00.000Z";

test.each([
  ["completed", "completed"],
  ["failed", "failed"],
  ["cancelled", "stopped"],
  ["interrupted", "interrupted"],
] as const)("a run Chef records as %s is %s for a plug-in, archived or not", (status, result) => {
  const threads = [thread(waiting, read, { status, endedAt: read })];
  const seen = ["idle", false, { result, endedAt: read }];

  expect(lastRunOf(threads)).toEqual(seen);
  expect(lastRunOf(threads, [], read)).toEqual(seen);
});

test("a new run keeps the result of the last one until it ends", () => {
  const threads = [thread(waiting, read, failed)];
  const during = (status: string) =>
    lastRunOf(threads, [{ missionId: waiting, threadId: waiting, status }]);

  const last = { result: "failed", endedAt: failed.endedAt };

  expect(during("preparing")).toEqual(["working", true, last]);
  expect(during("running")).toEqual(["working", false, last]);
  expect(during("awaiting-approval")).toEqual(["waiting", false, last]);
});

test("a mission with several conversations has the run that ended last, and is prepared until one works", () => {
  const older = thread(waiting, read, failed);
  const newer = thread(waiting, read, { status: "completed", endedAt: read }, running);
  const unused = thread(waiting, read, null, archived);
  const last = { result: "completed", endedAt: read };

  expect(lastRunOf([older, newer, unused])).toEqual(["idle", false, last]);
  expect(lastRunOf([unused, newer, older])).toEqual(["idle", false, last]);

  expect(
    lastRunOf(
      [older, newer],
      [
        { missionId: waiting, threadId: waiting, status: "preparing" },
        { missionId: waiting, threadId: running, status: "running" },
      ],
    ),
  ).toEqual(["working", false, last]);
});

test("an older server doesn't say how a run ended, which isn't the same as never having run", () => {
  const { lastEndedRun: _, ...older } = thread(waiting, read);
  const preparing = { missionId: waiting, threadId: waiting, status: "preparing" };

  expect(lastRunOf([older], [preparing])).toEqual(["working", true, undefined]);
  expect(lastRunOf([thread(waiting, read)])).toEqual(["idle", false, null]);
  expect(lastRunOf([])).toEqual(["idle", false, null]);
});
