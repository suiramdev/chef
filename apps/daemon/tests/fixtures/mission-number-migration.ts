import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";

const older = "8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a";
const newer = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const latest = "7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d";

function edit(filename: string, change: (database: Sqlite.Database) => void) {
  const database = new Sqlite(filename);

  change(database);
  database.close();
}

function insert(database: Sqlite.Database, id: string, name: string, at: string) {
  database
    .prepare(
      `INSERT INTO missions (id, name, mode, harness_id, approval_mode, last_activity_at)
        VALUES (?, ?, 'checkout', 'chef', 'auto', ?)`,
    )
    .run(id, name, at);
}

async function numbers(filename: string) {
  const database = await openDatabase(filename);
  const { missions } = await database.snapshot();

  await database.close();

  return new Map(missions.map((mission) => [mission.id, mission.number]));
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    edit(filename, (database) => {
      database.exec(`DROP INDEX missions_number;
        ALTER TABLE missions DROP COLUMN number;
        DROP TABLE mission_numbers;`);

      insert(database, newer, "Shelves", "2026-12-02T09:00:00.000Z");
      insert(database, older, "Pantry", "2026-12-01T09:00:00.000Z");
    });

    const migrated = await numbers(filename);

    assert.equal(migrated.get(older), 1, "the oldest mission is numbered first");
    assert.equal(migrated.get(newer), 2);
    assert.deepEqual(await numbers(filename), migrated, "opening again keeps every number");

    edit(filename, (database) => {
      database.prepare("DELETE FROM threads WHERE mission_id = ?").run(newer);
      database.prepare("DELETE FROM missions WHERE id = ?").run(newer);
      insert(database, latest, "Cellar", "2026-12-03T09:00:00.000Z");
    });

    const after = await numbers(filename);

    assert.equal(after.get(older), 1);
    assert.equal(after.get(latest), 3, "a deleted mission's number is never given again");
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-mission-number-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("mission number migration: ok");
