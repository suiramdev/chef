import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";

const taskId = "4f6c1d6e-1a7b-4c3e-9d2f-0a1b2c3d4e5f";
const missionId = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const threadId = "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e";
const pi = JSON.stringify({ botId: null, name: "Pi" });

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const version = db.pragma("user_version", { simple: true });
  const columns = db.prepare("SELECT name FROM pragma_table_info('mission_tasks')").pluck().all();

  const index = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'mission_tasks_one_editor'",
    )
    .pluck()
    .get();

  db.close();

  return { version, columns, index };
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    // SAFETY: a version 18 database never had the table.
    const rewound = new Sqlite(filename);
    rewound.exec("DROP TABLE mission_tasks; PRAGMA user_version = 18;");
    rewound.close();

    await (await openDatabase(filename)).close();

    const migrated = inspect(filename);

    assert.equal(migrated.version, 19);
    assert.equal(migrated.index, "mission_tasks_one_editor");
    assert.ok(migrated.columns.includes("started_at"));

    // SAFETY: pre-release builds created the table outside user_version, with an interrupted column and no started_at.
    const prerelease = new Sqlite(filename);
    prerelease.exec(`DROP TABLE mission_tasks;
      CREATE TABLE mission_tasks (
        id TEXT PRIMARY KEY,
        mission_id TEXT NOT NULL,
        thread_id TEXT NOT NULL UNIQUE,
        creator_thread_id TEXT NOT NULL,
        creator_json TEXT NOT NULL,
        assignee_json TEXT NOT NULL,
        above_json TEXT NOT NULL,
        title TEXT NOT NULL,
        brief TEXT NOT NULL,
        access TEXT NOT NULL CHECK (access IN ('edit', 'read')),
        status TEXT NOT NULL CHECK (status IN
          ('ready', 'running', 'awaiting-approval', 'done', 'failed', 'stopped')),
        interrupted INTEGER NOT NULL DEFAULT 0,
        result TEXT,
        delivered INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      PRAGMA user_version = 18;`);

    prerelease
      .prepare(
        `INSERT INTO mission_tasks (id, mission_id, thread_id, creator_thread_id, creator_json,
          assignee_json, above_json, title, brief, access, status, interrupted, created_at)
        VALUES (?, ?, ?, ?, ?, ?, '[]', 'Shelf', 'Build the shelf.', 'edit', 'ready', 1, ?)`,
      )
      .run(taskId, missionId, threadId, missionId, pi, pi, "2026-12-01T09:00:00.000Z");

    prerelease.close();

    const reopened = await openDatabase(filename);
    const task = await reopened.task(taskId);
    await reopened.close();

    assert.equal(task?.title, "Shelf");
    assert.equal(task?.status, "ready");
    assert.equal(task?.startedAt, null);
    assert.equal(inspect(filename).version, 19);
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-tasks-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("tasks migration: ok");
