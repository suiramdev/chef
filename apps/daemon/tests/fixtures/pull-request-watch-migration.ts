import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion31 } from "./version-31";

const missionId = "4b5c6d7e-8f90-4a1b-8c2d-3e4f5a6b7c8d";

const watchTables = ["pull_request_events", "pull_request_wake_ups", "pull_request_watches"];

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const version = db.pragma("user_version", { simple: true });
  const columns = db.prepare("SELECT name FROM pragma_table_info('missions')").pluck().all();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'pull_request_%'")
    .pluck()
    .all()
    .toSorted();

  db.close();

  return { version, columns, tables };
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();
    assert.equal(inspect(filename).version, schemaVersion);

    const version26 = new Sqlite(filename);

    restoreVersion31(version26);

    version26.exec(`
      ALTER TABLE missions DROP COLUMN watch_pull_requests;
      DROP TABLE pull_request_watches;
      DROP TABLE pull_request_events;
      DROP TABLE pull_request_wake_ups;
      PRAGMA user_version = 26;
    `);

    version26
      .prepare(
        `INSERT INTO missions (id, name, mode, harness_id, approval_mode, last_activity_at)
          VALUES (?, 'Shelves', 'checkout', 'pi', 'auto', '2026-12-01T09:00:00.000Z')`,
      )
      .run(missionId);

    version26.close();

    const reopened = await openDatabase(filename);
    const snapshot = await reopened.snapshot();

    await reopened.close();

    const after = inspect(filename);

    assert.equal(after.version, schemaVersion);
    assert.ok(after.columns.includes("watch_pull_requests"));
    assert.deepEqual(after.tables, watchTables);
    assert.equal(
      snapshot.missions.find((mission) => mission.id === missionId)?.watchPullRequests,
      null,
      "an existing mission follows the Settings default",
    );

    assert.equal(snapshot.threadSettings.watchPullRequests ?? false, false, "watching starts off");
    assert.deepEqual(snapshot.pullRequestWatches, []);
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-pull-request-watch-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("pull request watch migration: ok");
