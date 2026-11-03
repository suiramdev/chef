import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { defaultThreadLayout, type ConversationEvent, type Thread } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/errors";

const projectId = randomUUID();
const threadId = randomUUID();
const runId = randomUUID();
const childRunId = randomUUID();
const userMessageId = randomUUID();
const replyId = randomUUID();
const sessionId = "legacy-claude-session";
const sessionCwd = "/tmp/legacy-thread";

const Names = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ name: Schema.String })));
const Text = Schema.decodeUnknownSync(Schema.String);

const legacyHistory = [
  { runId, type: "message-start", messageId: userMessageId, role: "user" },
  { runId, type: "message-delta", messageId: userMessageId, text: "Inventory the pantry." },
  { runId, type: "message-end", messageId: userMessageId },
  { runId, type: "run-status", status: "running", message: null },
  { runId: childRunId, type: "run-started", parentRunId: runId, task: "Count jars", tools: [] },
  { runId: childRunId, type: "run-status", status: "completed", message: null },
  { runId, type: "message-start", messageId: replyId, role: "assistant" },
  { runId, type: "message-delta", messageId: replyId, text: "Twelve jars of flour." },
  { runId, type: "message-end", messageId: replyId },
  { runId, type: "run-status", status: "completed", message: null },
].map((event, index) => ({
  threadId,
  sequence: index + 1,
  createdAt: new Date(Date.UTC(2026, 9, 1, 9, 0, index)).toISOString(),
  ...event,
}));

function rewindToSingleConversation(filename: string) {
  const db = new Sqlite(filename);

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

  const claude = Text(
    db
      .prepare(
        "SELECT id FROM agent_accounts WHERE harness_id = 'claude' AND config_directory IS NULL",
      )
      .pluck()
      .get(),
  );

  db.prepare("INSERT INTO projects (id, name) VALUES (?, ?)").run(projectId, "Pantry");
  db.prepare(
    `INSERT INTO threads (id, project_id, name, mode, harness_id, agent_account_id, layout_json,
      last_activity_at, resume_token)
      VALUES (?, ?, 'Pantry inventory', 'checkout', 'claude', ?, ?, ?, json_object(
        'engine', 'claude', 'value', ?, 'cwd', ?))`,
  ).run(
    threadId,
    projectId,
    claude,
    JSON.stringify(defaultThreadLayout),
    legacyHistory.at(-1)!.createdAt,
    sessionId,
    sessionCwd,
  );

  db.prepare("INSERT INTO conversation_runs VALUES (?, ?, 'completed', NULL)").run(runId, threadId);
  db.prepare("INSERT INTO conversation_runs VALUES (?, ?, 'completed', ?)").run(
    childRunId,
    threadId,
    runId,
  );

  for (const event of legacyHistory)
    db.prepare("INSERT INTO conversation_events VALUES (?, ?, ?, ?)").run(
      threadId,
      event.runId,
      event.sequence,
      JSON.stringify(event),
    );

  db.close();
}

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const shape = {
    runColumns: Names(db.pragma("table_info(conversation_runs)")).map(({ name }) => name),
    eventKey: Names(
      db
        .prepare(
          "SELECT name FROM pragma_table_info('conversation_events') WHERE pk > 0 ORDER BY pk",
        )
        .all(),
    ).map(({ name }) => name),
    activeRunIndex: Text(
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'conversation_active_run'",
        )
        .pluck()
        .get(),
    ),
    eventIndexes: Names(db.pragma("index_list(conversation_events)")).map(({ name }) => name),
    foreignKeyViolations: db.pragma("foreign_key_check"),
  };

  db.close();

  return shape;
}

async function history(database: Database, conversationId: string) {
  const events: ConversationEvent[] = [];

  for (let cursor = 0; ;) {
    const page = await database.conversationReplay(conversationId, cursor);
    events.push(...page.events);

    if (page.cursor >= page.watermark || page.events.length === 0) return events;
    cursor = page.cursor;
  }
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-conversations-migration-"))),
    (directory) =>
      attempt(async () => {
        const filename = path.join(directory, "chef.sqlite");
        await (await openDatabase(filename)).close();
        rewindToSingleConversation(filename);

        const database = await openDatabase(filename);
        const shape = inspect(filename);

        assert.ok(shape.runColumns.includes("conversation_id"));
        assert.deepEqual(shape.eventKey, ["conversation_id", "sequence"]);
        assert.match(shape.activeRunIndex, /ON conversation_runs\(conversation_id\)/);
        assert.ok(shape.eventIndexes.includes("conversation_events_type"));
        assert.deepEqual(shape.foreignKeyViolations, []);

        assert.deepEqual(
          await history(database, threadId),
          legacyHistory,
          "the existing chat replays exactly as before",
        );

        assert.deepEqual(await database.threadConversations(threadId), [threadId]);
        assert.equal(await database.conversationThread(threadId), threadId);
        assert.deepEqual(await database.conversationSession(threadId), {
          sessionId,
          cwd: sessionCwd,
        });

        const thread: Thread = (await database.snapshot()).threads.find(
          (item) => item.id === threadId,
        )!;

        assert.deepEqual(thread.layout, defaultThreadLayout);

        const second = await database.createConversation(threadId);
        assert.equal(await database.conversationSession(second), null);
        assert.deepEqual(await history(database, second), []);

        const context = { mentions: [], attachmentIds: [] };
        const primaryRun = randomUUID();
        const secondRun = randomUUID();

        await database.beginConversationRun(
          thread,
          primaryRun,
          "Primary follow-up",
          false,
          context,
        );

        const secondEvents = await database.beginConversationRun(
          thread,
          secondRun,
          "Second chat",
          false,
          context,
          second,
        );

        assert.deepEqual(
          secondEvents.map((event) => event.sequence),
          [1, 2, 3, 4],
          "a new chat numbers its own events",
        );

        await assert.rejects(
          database.beginConversationRun(thread, randomUUID(), "Busy", false, context, second),
          "one active root run per conversation",
        );

        await assert.rejects(
          database.beginConversationRun(
            thread,
            randomUUID(),
            "Foreign",
            false,
            context,
            randomUUID(),
          ),
          /no longer belongs to the Thread/,
        );

        await database.setConversationSession(second, "second-session", sessionCwd);
        assert.deepEqual(await database.conversationSession(threadId), {
          sessionId,
          cwd: sessionCwd,
        });

        await database.setThreadLayout(threadId, {
          ...defaultThreadLayout,
          panes: [
            ...defaultThreadLayout.panes,
            {
              id: "chat-2",
              kind: "chat",
              repositoryId: null,
              sessionId: null,
              conversationId: second,
            },
          ],
        });

        await assert.rejects(
          database.setThreadLayout(threadId, {
            ...defaultThreadLayout,
            panes: [
              ...defaultThreadLayout.panes,
              {
                id: "chat-3",
                kind: "chat",
                repositoryId: null,
                sessionId: null,
                conversationId: randomUUID(),
              },
            ],
          }),
          /does not belong to this Thread/,
        );

        await database.interruptConversationRuns();
        await database.close();

        const reopened = await openDatabase(filename);
        const primary = await history(reopened, threadId);

        assert.deepEqual(primary.slice(0, legacyHistory.length), legacyHistory);
        assert.ok(
          primary.every((event) => event.type !== "message-delta" || event.text !== "Second chat"),
        );

        assert.deepEqual(
          (await history(reopened, second)).map((event) => event.type),
          ["message-start", "message-delta", "message-end", "run-status", "run-status"],
        );

        assert.deepEqual(await reopened.threadConversations(threadId), [threadId, second]);
        assert.deepEqual(await reopened.conversationSession(second), {
          sessionId: "second-session",
          cwd: sessionCwd,
        });

        assert.equal(
          (await reopened.snapshot()).threads.find((item) => item.id === threadId)?.layout.panes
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

process.stdout.write("Single-conversation database migrated to per-conversation history.\n");
