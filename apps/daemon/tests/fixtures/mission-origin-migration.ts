import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion31 } from "./version-31";

const parentId = "6b7c8d9e-0f1a-4b2c-8d3e-4f5a6b7c8d9e";
const childId = "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f";

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const version = db.pragma("user_version", { simple: true });
  const columns = db.prepare("SELECT name FROM pragma_table_info('missions')").pluck().all();

  db.close();

  return { version, columns };
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    assert.equal(inspect(filename).version, schemaVersion);
    assert.ok(inspect(filename).columns.includes("started_from_mission_id"));
    assert.ok(inspect(filename).columns.includes("started_from_bot_id"));

    const version22 = new Sqlite(filename);

    restoreVersion31(version22);

    version22.exec(`ALTER TABLE missions DROP COLUMN started_from_mission_id;
      ALTER TABLE missions DROP COLUMN started_from_bot_id;
      PRAGMA user_version = 22;`);

    const insert = version22.prepare(
      `INSERT INTO missions (id, name, mode, harness_id, approval_mode, last_activity_at, parent_mission_id)
        VALUES (?, ?, 'checkout', 'pi', 'auto', '2026-12-01T09:00:00.000Z', ?)`,
    );

    insert.run(parentId, "Shelves", null);
    insert.run(childId, "Labels", parentId);
    version22.close();

    const reopened = await openDatabase(filename);
    const missions = (await reopened.snapshot()).missions;

    await reopened.close();

    assert.equal(inspect(filename).version, schemaVersion);
    assert.deepEqual(
      missions.find((mission) => mission.id === childId)?.startedFrom,
      { type: "mission", missionId: parentId },
      "a sub-mission was started by its parent",
    );

    assert.equal(
      missions.find((mission) => mission.id === parentId)?.startedFrom,
      null,
      "a mission the user started has no starter",
    );
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-mission-origin-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("mission origin migration: ok");
