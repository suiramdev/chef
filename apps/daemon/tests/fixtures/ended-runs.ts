import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database, type ThreadRunContext } from "@chef/database";
import type { Mission, MissionActivity, ThreadStatus } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { snapshotReader } from "../../src/server/snapshot";
import { attempt, runPromise } from "../../src/shared/errors";

const noContext: ThreadRunContext = { mentions: [], attachmentIds: [] };

const newMission = (agentAccountId: string, name: string): Mission => {
  const now = new Date().toISOString();

  return {
    id: randomUUID(),
    projectId: null,
    harnessId: "chef",
    agentAccountId,
    model: null,
    effort: null,
    effortAuto: false,
    approvalMode: "ask",
    name,
    mode: "checkout",
    workspaces: [],
    lastActivityAt: now,
    lastReadAt: now,
    archivedAt: null,
    parentMissionId: null,
    ownerBotId: null,
    startedFrom: null,
  };
};

const endings = async (database: Database) =>
  new Map(
    (await database.snapshot()).threads.map((thread) => [thread.id, thread.lastEndedRun] as const),
  );

const end = (database: Database, mission: Mission, runId: string, status: ThreadStatus) =>
  database.appendThreadEvent({
    missionId: mission.id,
    runId,
    type: "run-status",
    status,
    message: null,
  });

async function begin(database: Database, mission: Mission, prompt: string, create = false) {
  const runId = randomUUID();
  const events = await database.beginThreadRun(mission, runId, prompt, create, noContext);

  await end(database, mission, runId, "running");

  return { runId, events };
}

async function eachEnding(database: Database, account: string) {
  const mission = newMission(account, "Rice");
  const status = async () => (await endings(database)).get(mission.id)?.status ?? null;
  const first = await begin(database, mission, "Rinse it", true);

  assert.equal(await status(), null, "a first run that is still going has not ended");

  await end(database, mission, first.runId, "failed");
  assert.equal(await status(), "failed");

  const second = await begin(database, mission, "Cook it");
  const child = randomUUID();

  await database.beginChildRun(mission.id, second.runId, child, "Count the grains", []);
  await end(database, mission, child, "completed");
  assert.equal(await status(), "failed", "a new run and its helpers keep the last result");

  const ended = await end(database, mission, second.runId, "cancelled");
  assert.deepEqual((await endings(database)).get(mission.id), {
    status: "cancelled",
    endedAt: ended.createdAt,
  });

  const third = await begin(database, mission, "Serve it");
  await end(database, mission, third.runId, "completed");
  assert.equal(await status(), "completed");
}

async function rewound(database: Database, account: string) {
  const mission = newMission(account, "Soup");
  const first = await begin(database, mission, "Boil it", true);
  const kept = await end(database, mission, first.runId, "failed");
  const second = await begin(database, mission, "Salt it");

  await end(database, mission, second.runId, "completed");

  const start = second.events.find((event) => event.type === "message-start");
  assert.ok(start?.type === "message-start");
  await database.rewindThread(mission.id, start.messageId);

  assert.deepEqual((await endings(database)).get(mission.id), {
    status: "failed",
    endedAt: kept.createdAt,
  });
}

async function onlyHandedOver(database: Database, account: string, file: string) {
  const mission = newMission(account, "Bread");
  const { runId } = await begin(database, mission, "Knead it", true);

  await end(database, mission, runId, "failed");

  const direct = new Sqlite(file);
  direct
    .prepare(
      "INSERT INTO thread_runs (id, mission_id, thread_id, status) VALUES (?, ?, ?, 'completed')",
    )
    .run(randomUUID(), mission.id, mission.id);

  direct.close();

  return mission.id;
}

async function endedWhileRead(database: Database, account: string) {
  const mission = newMission(account, "Stew");
  const { runId } = await begin(database, mission, "Simmer it", true);
  let activity: MissionActivity[] = [
    { missionId: mission.id, threadId: mission.id, status: "running" },
  ];

  const read = snapshotReader({
    store: {
      snapshot: async () => {
        const stale = await database.snapshot();

        await end(database, mission, runId, "failed");
        activity = [];

        return stale;
      },
    },
    terminals: { projectSession: (session) => session },
    threads: {
      activity: () => activity,
      chatActivity: () => [],
      waitingApprovals: () => [],
      compactingThreadIds: () => [],
    },
    draftAssistant: { assists: () => [] },
    mcpServers: { list: async () => [] },
    credentials: { list: async () => [] },
    connectors: { state: () => ({ checkedAt: null, updates: [] }) },
    hosted: { revision: () => "" },
    keepAwake: { unavailable: undefined },
    projectsDirectory: "/",
  });

  const snapshot = await read();
  const thread = snapshot.threads.find(({ id }) => id === mission.id);

  assert.equal(thread?.lastEndedRun, null);
  assert.equal(snapshot.activity.length, 1, "a mission never looks idle before its result shows");
}

const exercise = (file: string) =>
  attempt(async () => {
    const database = await openDatabase(file);
    const account = (await database.snapshot()).agentAccounts.find(
      ({ harnessId }) => harnessId === "chef",
    )?.id;

    assert.ok(account);
    await eachEnding(database, account);
    await rewound(database, account);
    await endedWhileRead(database, account);

    const bread = await onlyHandedOver(database, account, file);
    const lost = newMission(account, "Cake");
    const again = newMission(account, "Pie");

    await begin(database, lost, "Bake it", true);
    const { runId } = await begin(database, again, "Bake it", true);
    await end(database, again, runId, "completed");
    await database.interruptThreadRuns();

    const before = await endings(database);

    assert.equal(before.get(bread)?.status, "failed");
    assert.equal(before.get(lost.id)?.status, "interrupted");
    assert.equal(before.get(again.id)?.status, "completed");

    await database.close();

    const direct = new Sqlite(file);
    direct.exec(`ALTER TABLE threads DROP COLUMN ended_run_status;
      ALTER TABLE threads DROP COLUMN ended_run_at;`);

    direct.close();

    const reopened = await openDatabase(file);

    assert.deepEqual(await endings(reopened), before, "an update finds the same endings");
    await reopened.close();
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-ended-runs-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("ended runs: ok");
