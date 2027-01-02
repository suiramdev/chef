import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion31 } from "./version-31";

const missionId = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const version = db.pragma("user_version", { simple: true });
  const columns = db.prepare("SELECT name FROM pragma_table_info('missions')").pluck().all();
  const owners = db.prepare("SELECT owner_bot_id FROM missions").pluck().all();

  db.close();

  return { version, columns, owners };
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    assert.equal(inspect(filename).version, schemaVersion);
    assert.ok(inspect(filename).columns.includes("owner_bot_id"));

    const version20 = new Sqlite(filename);

    restoreVersion31(version20);

    version20.exec("ALTER TABLE missions DROP COLUMN owner_bot_id; PRAGMA user_version = 20;");
    version20
      .prepare(
        `INSERT INTO missions (id, name, mode, harness_id, approval_mode, last_activity_at)
        VALUES (?, 'Shelves', 'checkout', 'pi', 'auto', '2026-12-01T09:00:00.000Z')`,
      )
      .run(missionId);

    version20.close();

    const reopened = await openDatabase(filename);
    const mission = (await reopened.snapshot()).missions.find((item) => item.id === missionId);

    await reopened.close();

    const migrated = inspect(filename);

    assert.equal(migrated.version, schemaVersion);
    assert.deepEqual(migrated.owners, [null], "existing missions are migrated with no owner");
    assert.equal(mission?.ownerBotId, null, "the snapshot sends the owner as No agent");
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-mission-owner-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("mission owner migration: ok");
