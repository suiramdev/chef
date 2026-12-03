import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database, type ThreadRunContext } from "@chef/database";
import { defaultMissionLayout, isThreadUnread, type Mission } from "@chef/domain";

const noContext: ThreadRunContext = { mentions: [], attachmentIds: [] };

async function readState(database: Database, mission: Mission) {
  const snapshot = await database.snapshot();
  const thread = snapshot.threads.find((candidate) => candidate.id === mission.id);
  const stored = snapshot.missions.find((candidate) => candidate.id === mission.id);

  assert.ok(thread && stored);

  return { unread: isThreadUnread(thread), missionActivity: stored.lastActivityAt };
}

const directory = await mkdtemp(path.join(tmpdir(), "chef-unread-activity-"));

try {
  const database = await openDatabase(path.join(directory, "chef.sqlite"));

  try {
    const agentAccountId = (await database.snapshot()).agentAccounts.find(
      (account) => account.harnessId === "pi",
    )?.id;

    assert.ok(agentAccountId);

    const mission = {
      id: randomUUID(),
      projectId: null,
      harnessId: "pi",
      agentAccountId,
      model: null,
      effort: null,
      effortAuto: false,
      approvalMode: "ask",
      name: "Unread only on output",
      mode: "checkout",
      workspaces: [],
      layout: defaultMissionLayout,
      lastActivityAt: new Date().toISOString(),
      lastReadAt: new Date().toISOString(),
      archivedAt: null,
      parentMissionId: null,
    } satisfies Mission;

    const runId = randomUUID();
    const status = (
      id: string,
      value: "running" | "awaiting-approval" | "completed" | "cancelled",
    ) =>
      database.appendThreadEvent({
        missionId: mission.id,
        runId: id,
        type: "run-status",
        status: value,
        message: null,
      });

    await database.beginThreadRun(mission, runId, "Plan the menu.", true, noContext);
    const started = await readState(database, mission);

    assert.equal(started.unread, false, "preparing a run is not an output");

    await status(runId, "running");
    const childRunId = randomUUID();
    await database.beginChildRun(mission.id, runId, childRunId, "Count jars", []);
    await status(childRunId, "running");
    await status(childRunId, "completed");

    const thinking = await readState(database, mission);

    assert.equal(thinking.unread, false, "thinking and child runs ending stay read");
    assert.equal(thinking.missionActivity, started.missionActivity);

    await status(runId, "awaiting-approval");
    assert.equal((await readState(database, mission)).unread, true, "a pending decision is unread");

    await database.setThreadRead(mission.id, true);
    await status(runId, "running");
    assert.equal((await readState(database, mission)).unread, false);

    await status(runId, "completed");
    const finished = await readState(database, mission);

    assert.equal(finished.unread, true, "a finished reply is unread");
    assert.notEqual(finished.missionActivity, started.missionActivity);

    await database.setThreadRead(mission.id, true);
    const cancelledRunId = randomUUID();
    await database.beginThreadRun(mission, cancelledRunId, "Never mind.", false, noContext);
    await status(cancelledRunId, "running");
    await status(cancelledRunId, "cancelled");
    assert.equal((await readState(database, mission)).unread, false, "a stopped run is no output");
  } finally {
    await database.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
