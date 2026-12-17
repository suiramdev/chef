import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import { ThreadEvent } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";

const conversationId = "4f6c1d6e-1a7b-4c3e-9d2f-0a1b2c3d4e5f";
const missionId = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const threadId = "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e";
const runId = "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const pi = JSON.stringify({ botId: null, name: "Pi" });

const oldLead =
  "Split the work. Work for another agent goes out as a task with create_task; work that can ship as its own pull request goes to create_mission. Give each agent a self-contained brief with the goal, the relevant files and what done looks like, then end your turn: each task's result comes back to you when it ends.";

const newLead =
  "Split the work. Work for another agent goes out as a conversation you start with start_conversation; work that can ship as its own pull request goes to create_mission. Give each agent a self-contained brief with the goal, the relevant files and what done looks like, then end your turn: each conversation's result comes back to you when it ends.";

const taskColumns = `id TEXT PRIMARY KEY,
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
    ('ready', 'running', 'awaiting-approval', 'done', 'failed', 'stopped')),`;

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const version = db.pragma("user_version", { simple: true });
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%task%'")
    .pluck()
    .all();

  const columns = db
    .prepare("SELECT name FROM pragma_table_info('agent_conversations')")
    .pluck()
    .all();

  const indexes = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE '%one_editor'")
    .pluck()
    .all();

  db.close();

  return { version, tables, columns, indexes };
}

function insertTask(db: Sqlite.Database, extra: { column: string; value: number } | null) {
  db.prepare(
    `INSERT INTO mission_tasks (id, mission_id, thread_id, creator_thread_id, creator_json,
      assignee_json, above_json, title, brief, access, status, created_at${extra ? `, ${extra.column}` : ""})
    VALUES (?, ?, ?, ?, ?, ?, '[]', 'Shelf', 'Build the shelf.', 'edit', 'ready', ?${extra ? ", ?" : ""})`,
  ).run(
    conversationId,
    missionId,
    threadId,
    missionId,
    pi,
    pi,
    "2026-12-01T09:00:00.000Z",
    ...(extra ? [extra.value] : []),
  );
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    const fresh = inspect(filename);

    assert.equal(fresh.version, schemaVersion);
    assert.deepEqual(fresh.tables, []);
    assert.deepEqual(fresh.indexes, ["agent_conversations_one_editor"]);
    assert.ok(fresh.columns.includes("started_at"));

    for (const rewound of [19, 18]) {
      const older = new Sqlite(filename);

      older.exec(`PRAGMA user_version = ${rewound};`);
      older.close();
      await (await openDatabase(filename)).close();

      const again = inspect(filename);

      assert.equal(again.version, schemaVersion, `a database rewound to ${rewound} migrates again`);
      assert.deepEqual(again.tables, []);
      assert.deepEqual(again.indexes, ["agent_conversations_one_editor"]);
    }

    // SAFETY: a version 18 database never had the table; it is created at 19 and renamed at 20.
    const rewound = new Sqlite(filename);
    rewound.exec("DROP TABLE agent_conversations; PRAGMA user_version = 18;");
    rewound.close();

    await (await openDatabase(filename)).close();

    assert.deepEqual(inspect(filename).tables, []);
    assert.deepEqual(inspect(filename).indexes, ["agent_conversations_one_editor"]);

    const version19 = new Sqlite(filename);
    version19.exec(`DROP TABLE agent_conversations;
      CREATE TABLE mission_tasks (${taskColumns}
        result TEXT,
        delivered INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        started_at TEXT
      );
      CREATE UNIQUE INDEX mission_tasks_one_editor ON mission_tasks (mission_id)
        WHERE access = 'edit' AND status IN ('running', 'awaiting-approval');
      PRAGMA user_version = 19;`);

    insertTask(version19, null);
    version19
      .prepare(
        `INSERT INTO bots (id, name, title, description, instructions, harness_id, approval_mode,
          skills_json, mcp_servers_json, availability_json, position, created_at)
        VALUES ('lead', 'Lead', 'Team lead', 'Plans.', ?, 'pi', 'auto', '{"type":"all"}', '[]',
          '{"type":"everywhere"}', 0, '2026-12-01T09:00:00.000Z')`,
      )
      .run(oldLead);

    version19
      .prepare("INSERT INTO missions (id, name, mode) VALUES (?, 'Shelves', 'checkout')")
      .run(missionId);

    version19
      .prepare("INSERT INTO threads (id, mission_id, created_at) VALUES (?, ?, ?)")
      .run(missionId, missionId, "2026-12-01T09:00:00.000Z");

    version19
      .prepare(
        "INSERT INTO thread_runs (id, mission_id, thread_id, status) VALUES (?, ?, ?, 'completed')",
      )
      .run(runId, missionId, missionId);

    version19
      .prepare(
        "INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event) VALUES (?, ?, ?, 1, ?)",
      )
      .run(
        missionId,
        missionId,
        runId,
        JSON.stringify({
          missionId,
          runId,
          sequence: 1,
          createdAt: "2026-12-01T09:00:00.000Z",
          type: "task-created",
          taskId: conversationId,
          taskThreadId: threadId,
          title: "Shelf",
          assignee: { botId: null, name: "Pi" },
          access: "edit",
        }),
      );

    version19.close();

    const reopened = await openDatabase(filename);
    const conversation = await reopened.conversation(conversationId);
    await reopened.close();

    assert.equal(conversation?.title, "Shelf");
    assert.equal(conversation?.threadId, threadId);

    const migrated = inspect(filename);

    assert.equal(migrated.version, schemaVersion);
    assert.deepEqual(migrated.tables, []);
    assert.deepEqual(migrated.indexes, ["agent_conversations_one_editor"]);

    const raw = new Sqlite(filename, { readonly: true });
    const event = Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(
      raw.prepare("SELECT event FROM thread_events").pluck().get(),
    );

    const instructions = raw
      .prepare("SELECT instructions FROM bots WHERE id = 'lead'")
      .pluck()
      .get();

    raw.close();

    assert.deepEqual(
      event.type === "conversation-started" && {
        conversationId: event.conversationId,
        conversationThreadId: event.conversationThreadId,
      },
      { conversationId, conversationThreadId: threadId },
    );

    assert.equal(instructions, newLead);

    // SAFETY: pre-release builds created the table outside user_version, with an interrupted column and no started_at.
    const prerelease = new Sqlite(filename);
    prerelease.exec(`DROP TABLE agent_conversations;
      CREATE TABLE mission_tasks (${taskColumns}
        interrupted INTEGER NOT NULL DEFAULT 0,
        result TEXT,
        delivered INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      PRAGMA user_version = 18;`);

    insertTask(prerelease, { column: "interrupted", value: 1 });
    prerelease.close();

    const recovered = await openDatabase(filename);
    const carried = await recovered.conversation(conversationId);
    await recovered.close();

    assert.equal(carried?.title, "Shelf");
    assert.equal(carried?.status, "ready");
    assert.equal(carried?.startedAt, null);
    assert.equal(inspect(filename).version, schemaVersion);
    assert.deepEqual(inspect(filename).tables, []);
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-conversations-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("conversations migration: ok");
