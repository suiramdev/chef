import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { defaultMissionLayout, type ThreadEvent, type Mission } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { rewindToLegacyNames } from "./legacy-names";

const projectId = randomUUID();
const missionId = randomUUID();
const terminalMissionId = randomUUID();
const mentionedMissionId = randomUUID();
const runId = randomUUID();
const childRunId = randomUUID();
const userMessageId = randomUUID();
const replyId = randomUUID();
const sessionId = "legacy-pi-session";
const sessionCwd = "/tmp/legacy-mission";

const Names = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ name: Schema.String })));
const Text = Schema.decodeUnknownSync(Schema.String);

const legacyHistory = [
  {
    runId,
    type: "message-start",
    messageId: userMessageId,
    role: "user",
    context: {
      mentions: [{ start: 0, end: 4, target: { type: "mission", missionId: mentionedMissionId } }],
      attachments: [],
    },
  },
  { runId, type: "message-delta", messageId: userMessageId, text: "Inventory the pantry." },
  { runId, type: "message-end", messageId: userMessageId },
  { runId, type: "run-status", status: "running", message: null },
  { runId: childRunId, type: "run-started", parentRunId: runId, mission: "Count jars", tools: [] },
  { runId: childRunId, type: "run-status", status: "completed", message: null },
  { runId, type: "message-start", messageId: replyId, role: "assistant" },
  { runId, type: "message-delta", messageId: replyId, text: "Twelve jars of flour." },
  { runId, type: "message-end", messageId: replyId },
  { runId, type: "run-status", status: "completed", message: null },
].map((event, index) => ({
  missionId,
  sequence: index + 1,
  createdAt: new Date(Date.UTC(2026, 9, 1, 9, 0, index)).toISOString(),
  ...event,
}));

const storedHistory = legacyHistory.map(({ missionId: threadId, ...event }) =>
  event.messageId === userMessageId && event.type === "message-start"
    ? {
        threadId,
        ...event,
        context: {
          attachments: [],
          mentions: [
            { start: 0, end: 4, target: { type: "thread", threadId: mentionedMissionId } },
          ],
        },
      }
    : { threadId, ...event },
);

const legacyLayout = {
  rootId: "chat",
  panes: [{ id: "chat", kind: "chat", repositoryId: null, sessionId: null }],
  groups: [{ id: "chat", tabIds: ["chat"], activeTabId: "chat" }],
  splits: [],
};

function rewindToSingleThread(filename: string) {
  const db = new Sqlite(filename);

  rewindToLegacyNames(db);

  db.exec(`PRAGMA foreign_keys = OFF;
    DROP TABLE conversation_events;
    DROP TABLE conversation_runs;
    DROP TABLE conversations;
    CREATE TABLE conversation_runs (
      id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id), status TEXT NOT NULL,
      parent_run_id TEXT REFERENCES conversation_runs(id)
    );
    CREATE UNIQUE INDEX conversation_active_run ON conversation_runs(thread_id)
      WHERE parent_run_id IS NULL AND status IN ('preparing', 'running', 'awaiting-approval');
    CREATE TABLE conversation_events (
      thread_id TEXT NOT NULL REFERENCES threads(id), run_id TEXT NOT NULL REFERENCES conversation_runs(id),
      sequence INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (thread_id, sequence)
    );
    CREATE INDEX conversation_events_type ON conversation_events(json_extract(event, '$.type'));`);

  const pi = Text(
    db.prepare("SELECT id FROM agent_accounts WHERE harness_id = 'pi'").pluck().get(),
  );

  db.prepare("INSERT INTO projects (id, name) VALUES (?, ?)").run(projectId, "Pantry");
  db.prepare(
    `INSERT INTO threads (id, project_id, name, mode, harness_id, agent_account_id, layout_json,
      last_activity_at, resume_token)
      VALUES (?, ?, 'Pantry inventory', 'checkout', 'pi', ?, ?, ?, json_object(
        'engine', 'pi', 'value', ?, 'cwd', ?))`,
  ).run(
    missionId,
    projectId,
    pi,
    JSON.stringify(legacyLayout),
    legacyHistory.at(-1)!.createdAt,
    sessionId,
    sessionCwd,
  );

  db.prepare(
    `INSERT INTO threads (id, project_id, name, mode, harness_id, layout_json, last_activity_at)
      VALUES (?, ?, 'Terminal only', 'checkout', NULL, ?, ?)`,
  ).run(
    terminalMissionId,
    projectId,
    JSON.stringify(legacyLayout),
    legacyHistory.at(-1)!.createdAt,
  );

  db.prepare("INSERT INTO conversation_runs VALUES (?, ?, 'completed', NULL)").run(
    runId,
    missionId,
  );

  db.prepare("INSERT INTO conversation_runs VALUES (?, ?, 'completed', ?)").run(
    childRunId,
    missionId,
    runId,
  );

  for (const event of storedHistory)
    db.prepare("INSERT INTO conversation_events VALUES (?, ?, ?, ?)").run(
      missionId,
      event.runId,
      event.sequence,
      JSON.stringify(event),
    );

  db.close();
}

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const shape = {
    runColumns: Names(db.pragma("table_info(thread_runs)")).map(({ name }) => name),
    agentSessionColumns: Names(db.pragma("table_info(thread_agent_sessions)")).map(
      ({ name }) => name,
    ),
    eventKey: Names(
      db
        .prepare("SELECT name FROM pragma_table_info('thread_events') WHERE pk > 0 ORDER BY pk")
        .all(),
    ).map(({ name }) => name),
    activeRunIndex: Text(
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'thread_active_run'",
        )
        .pluck()
        .get(),
    ),
    eventIndexes: Names(db.pragma("index_list(thread_events)")).map(({ name }) => name),
    foreignKeyViolations: db.pragma("foreign_key_check"),
  };

  db.close();

  return shape;
}

async function history(database: Database, threadId: string) {
  const events: ThreadEvent[] = [];

  for (let cursor = 0; ;) {
    const page = await database.threadReplay(threadId, cursor);
    events.push(...page.events);

    if (page.cursor >= page.watermark || page.events.length === 0) return events;
    cursor = page.cursor;
  }
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-threads-migration-"))),
    (directory) =>
      attempt(async () => {
        const filename = path.join(directory, "chef.sqlite");
        await (await openDatabase(filename)).close();
        rewindToSingleThread(filename);

        const database = await openDatabase(filename);
        const shape = inspect(filename);

        assert.ok(shape.runColumns.includes("thread_id"));
        assert.deepEqual(shape.agentSessionColumns.toSorted(), [
          "bot_id",
          "cwd",
          "mission_id",
          "session_id",
          "thread_id",
        ]);

        assert.deepEqual(shape.eventKey, ["thread_id", "sequence"]);
        assert.match(shape.activeRunIndex, /thread_runs"?\s*\("?thread_id"?\)/);
        assert.ok(shape.eventIndexes.includes("thread_events_type"));
        assert.deepEqual(shape.foreignKeyViolations, []);

        assert.deepEqual(
          await history(database, missionId),
          legacyHistory,
          "the existing thread replays exactly as before",
        );

        assert.deepEqual(await database.missionThreads(missionId), [missionId]);
        assert.equal(await database.threadMission(missionId), missionId);
        assert.deepEqual(await database.threadSession(missionId), {
          sessionId,
          cwd: sessionCwd,
          resumeAt: null,
        });

        assert.deepEqual(await database.missionThreads(terminalMissionId), []);
        assert.equal(await database.threadMission(terminalMissionId), null);

        const migrated = await database.snapshot();

        assert.deepEqual(
          migrated.threads.map((thread) => [thread.id, thread.missionId, thread.lastActivityAt]),
          [[missionId, missionId, legacyHistory.at(-1)!.createdAt]],
          "only the agent Mission gets a Thread, with its read state",
        );

        const mission: Mission = (await database.snapshot()).missions.find(
          (item) => item.id === missionId,
        )!;

        assert.deepEqual(mission.layout, {
          ...legacyLayout,
          panes: [{ id: "chat", kind: "thread", repositoryId: null, sessionId: null }],
        });

        const second = await database.createThread(missionId);
        assert.equal(await database.threadSession(second), null);
        assert.deepEqual(await history(database, second), []);

        const context = { mentions: [], attachmentIds: [] };
        const primaryRun = randomUUID();
        const secondRun = randomUUID();

        await database.beginThreadRun(mission, primaryRun, "Primary follow-up", false, context);

        const secondEvents = await database.beginThreadRun(
          mission,
          secondRun,
          "Second thread",
          false,
          context,
          second,
        );

        assert.deepEqual(
          secondEvents.map((event) => event.sequence),
          [1, 2, 3, 4],
          "a new thread numbers its own events",
        );

        await assert.rejects(
          database.beginThreadRun(mission, randomUUID(), "Busy", false, context, second),
          "one active root run per thread",
        );

        await assert.rejects(
          database.beginThreadRun(mission, randomUUID(), "Foreign", false, context, randomUUID()),
          /no longer belongs to the Mission/,
        );

        await database.setThreadSession(second, "second-session", sessionCwd);
        assert.deepEqual(await database.threadSession(missionId), {
          sessionId,
          cwd: sessionCwd,
          resumeAt: null,
        });

        await database.setMissionLayout(missionId, {
          ...defaultMissionLayout,
          panes: [
            ...defaultMissionLayout.panes,
            {
              id: "thread-2",
              kind: "thread",
              repositoryId: null,
              sessionId: null,
              threadId: second,
            },
          ],
        });

        await assert.rejects(
          database.setMissionLayout(missionId, {
            ...defaultMissionLayout,
            panes: [
              ...defaultMissionLayout.panes,
              {
                id: "thread-3",
                kind: "thread",
                repositoryId: null,
                sessionId: null,
                threadId: randomUUID(),
              },
            ],
          }),
          /does not belong to this Mission/,
        );

        await database.interruptThreadRuns();
        await database.close();

        const reopened = await openDatabase(filename);
        const primary = await history(reopened, missionId);

        assert.deepEqual(primary.slice(0, legacyHistory.length), legacyHistory);
        assert.ok(
          primary.every(
            (event) => event.type !== "message-delta" || event.text !== "Second thread",
          ),
        );

        assert.deepEqual(
          (await history(reopened, second)).map((event) => event.type),
          ["message-start", "message-delta", "message-end", "run-status", "run-status"],
        );

        assert.deepEqual(await reopened.missionThreads(missionId), [missionId, second]);
        assert.deepEqual(await reopened.threadSession(second), {
          sessionId: "second-session",
          cwd: sessionCwd,
          resumeAt: null,
        });

        assert.equal(
          (await reopened.snapshot()).missions.find((item) => item.id === missionId)?.layout.panes
            .length,
          2,
        );

        await reopened.close();
        assert.deepEqual(inspect(filename).foreignKeyViolations, []);
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write("Pre-Mission database migrated to Missions holding per-Thread history.\n");
