import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion31 } from "./version-31";

const missionId = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const extraThreadId = "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e";
const conversationThreadId = "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const conversationId = "4f6c1d6e-1a7b-4c3e-9d2f-0a1b2c3d4e5f";
const mainRunId = "8d9e0f1a-2b3c-4d4e-9f5a-6b7c8d9e0f1a";
const extraRunId = "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b";
const conversationRunId = "0f1a2b3c-4d5e-4f6a-9b7c-8d9e0f1a2b3c";
const conversationChildRunId = "1a2b3c4d-5e6f-4a7b-8c8d-9e0f1a2b3c4d";
const keptAttachmentId = "2b3c4d5e-6f7a-4b8c-9d9e-0f1a2b3c4d5e";
const retiredAttachmentId = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const at = "2026-12-01T09:00:00.000Z";
const pi = JSON.stringify({ botId: null, name: "Pi" });

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

const oldLead = [
  "You are the user's main point of contact. Work out what they want, split it into clear pieces of work and hand each to the agent best suited for it: Dev for implementation and bug fixes, Reviewer for code review, Eggbot for designing or changing agents. Work for another agent goes out as a conversation you start with start_conversation; work that can ship as its own pull request goes to create_mission. Give each agent a self-contained brief with the goal, the relevant files and what done looks like, then end your turn: each conversation's result comes back to you when it ends.",
  "Answer quick questions yourself, and ask the user one short question when the request is ambiguous instead of guessing. Do not write code yourself when Dev can; send finished changes to Reviewer before you report them done.",
  "Do not send the user progress updates; message them only when you need their attention. When the work is done, tell them what changed, who did it and what was verified, and pass on anything that is still open.",
].join("\n\n");

const oldDev =
  "Read the surrounding code before changing it. Keep changes small and focused, match the existing style and conventions, and verify your work with the project's own checks before reporting back. Say what you changed and what you could not verify.";

const oldReviewer =
  "Review the changes you are asked about; read whole files, not only the diff. Report concrete findings with the file and line, the failure scenario and a suggested fix, most severe first. Do not edit files: describe the fix instead. When nothing is wrong, say so plainly.";

const edited = "Always hand work out with start_conversation, my way.";

function event(
  threadId: string,
  runId: string,
  sequence: number,
  body: { readonly [key: string]: Json },
) {
  return {
    threadId,
    runId,
    sequence,
    json: JSON.stringify({ missionId, runId, sequence, createdAt: at, ...body }),
  };
}

function message(threadId: string, runId: string, first: number, text: string, extra = {}) {
  const messageId = randomUUID();

  return [
    event(threadId, runId, first, { type: "message-start", messageId, role: "user", ...extra }),
    event(threadId, runId, first + 1, { type: "message-delta", messageId, text }),
    event(threadId, runId, first + 2, { type: "message-end", messageId }),
  ];
}

const attached = (id: string) => ({
  context: {
    mentions: [],
    attachments: [{ id, name: "menu.txt", mediaType: "text/plain", size: 4 }],
  },
});

function seedVersion27(filename: string) {
  const db = new Sqlite(filename);

  restoreVersion31(db);

  db.exec(`CREATE TABLE agent_conversations (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      thread_id TEXT NOT NULL UNIQUE,
      creator_thread_id TEXT NOT NULL,
      creator_json TEXT NOT NULL,
      assignee_json TEXT NOT NULL,
      above_json TEXT NOT NULL,
      title TEXT NOT NULL,
      brief TEXT NOT NULL,
      access TEXT NOT NULL,
      status TEXT NOT NULL,
      result TEXT,
      delivered INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      started_at TEXT
    );
    CREATE UNIQUE INDEX agent_conversations_one_editor ON agent_conversations (mission_id)
      WHERE access = 'edit' AND status IN ('running', 'awaiting-approval');
    PRAGMA user_version = 27;`);

  const bot = db.prepare(
    `INSERT INTO bots (id, name, title, description, instructions, harness_id, approval_mode,
      skills_json, mcp_servers_json, availability_json, position, created_at)
    VALUES (?, ?, 'Agent', 'Works.', ?, 'pi', 'auto', '{"type":"all"}', '[]',
      '{"type":"everywhere"}', ?, ?)`,
  );

  for (const [index, [name, instructions]] of [
    ["Lead", oldLead],
    ["Dev", oldDev],
    ["Reviewer", oldReviewer],
    ["Sous", edited],
  ].entries())
    bot.run(name.toLowerCase(), name, instructions, index, at);

  db.prepare(
    `INSERT INTO missions (id, name, mode, harness_id, approval_mode, last_activity_at)
      VALUES (?, 'Shelves', 'checkout', 'pi', 'auto', ?)`,
  ).run(missionId, at);

  const thread = db.prepare(
    "INSERT INTO threads (id, mission_id, created_at, last_activity_at) VALUES (?, ?, ?, ?)",
  );

  for (const id of [missionId, extraThreadId, conversationThreadId])
    thread.run(id, missionId, at, at);

  const run = db.prepare(
    "INSERT INTO thread_runs (id, mission_id, thread_id, status, parent_run_id) VALUES (?, ?, ?, 'completed', ?)",
  );

  run.run(mainRunId, missionId, missionId, null);
  run.run(extraRunId, missionId, extraThreadId, null);
  run.run(conversationRunId, missionId, conversationThreadId, null);
  run.run(conversationChildRunId, missionId, conversationThreadId, conversationRunId);

  const insertEvent = db.prepare(
    "INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event) VALUES (?, ?, ?, ?, ?)",
  );

  for (const item of [
    ...message(missionId, mainRunId, 1, "Build the shelves.", attached(keptAttachmentId)),
    event(missionId, mainRunId, 4, {
      type: "conversation-started",
      conversationId,
      conversationThreadId,
      title: "Shelf",
      assignee: { botId: null, name: "Pi" },
      access: "edit",
    }),
    event(missionId, mainRunId, 5, { type: "run-status", status: "completed", message: null }),
    ...message(extraThreadId, extraRunId, 1, "Paint them.", attached(retiredAttachmentId)),
    ...message(conversationThreadId, conversationRunId, 1, "Build one shelf."),
    event(conversationThreadId, conversationChildRunId, 4, {
      type: "run-status",
      status: "completed",
      message: null,
    }),
  ])
    insertEvent.run(missionId, item.threadId, item.runId, item.sequence, item.json);

  const attachment = db.prepare(
    `INSERT INTO attachments (id, mission_id, name, media_type, size, created_at)
      VALUES (?, ?, 'menu.txt', 'text/plain', 4, ?)`,
  );

  attachment.run(keptAttachmentId, missionId, at);
  attachment.run(retiredAttachmentId, missionId, at);

  db.prepare(
    `INSERT INTO agent_conversations (id, mission_id, thread_id, creator_thread_id, creator_json,
      assignee_json, above_json, title, brief, access, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '[]', 'Shelf', 'Build one shelf.', 'edit', 'done', ?)`,
  ).run(conversationId, missionId, conversationThreadId, missionId, pi, pi, at);

  const session = db.prepare(
    `INSERT INTO thread_agent_sessions (thread_id, bot_id, mission_id, session_id, cwd)
      VALUES (?, 'dev', ?, ?, '/tmp')`,
  );

  session.run(missionId, missionId, "kept-session");
  session.run(conversationThreadId, missionId, "retired-session");

  const held = db.prepare(
    `INSERT INTO held_messages (id, mission_id, thread_id, prompt, context_json, request_json, created_at)
      VALUES (?, ?, ?, 'Later.', '{"mentions":[],"attachments":[]}', '{}', ?)`,
  );

  held.run("held-main", missionId, missionId, at);
  held.run("held-extra", missionId, extraThreadId, at);

  db.prepare(
    `INSERT INTO agent_messages (id, kind, sender_bot_id, sender_name, peer, origin_thread_id,
      target_thread_id, exchange_id, text, ask, status, created_at)
    VALUES ('retired-message', 'message', 'lead', 'Lead', 'dev', ?, ?, 'exchange', 'Hi.', 0, 'sent', ?)`,
  ).run(missionId, conversationThreadId, at);

  db.close();
}

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const column = (query: string) => db.prepare(query).pluck().all().map(String);
  const instructions = (name: string) =>
    String(db.prepare("SELECT instructions FROM bots WHERE name = ?").pluck().get(name));

  const state = {
    version: db.pragma("user_version", { simple: true }),
    tables: column(
      "SELECT name FROM sqlite_master WHERE name LIKE '%conversation%' OR name LIKE '%task%'",
    ),
    threads: column("SELECT id FROM threads ORDER BY id"),
    runs: column("SELECT id FROM thread_runs ORDER BY id"),
    eventThreads: column("SELECT DISTINCT thread_id FROM thread_events"),
    sessions: column("SELECT session_id FROM thread_agent_sessions"),
    held: column("SELECT id FROM held_messages"),
    attachments: column("SELECT id FROM attachments"),
    agentMessages: column("SELECT id FROM agent_messages"),
    instructions: {
      lead: instructions("Lead"),
      dev: instructions("Dev"),
      reviewer: instructions("Reviewer"),
      sous: instructions("Sous"),
    },
  };

  db.close();

  return state;
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    const fresh = inspect(filename);

    assert.equal(fresh.version, schemaVersion);
    assert.ok(schemaVersion >= 28);
    assert.deepEqual(fresh.tables, [], "a new database has no conversations table");

    seedVersion27(filename);

    const reopened = await openDatabase(filename);
    const replay = await reopened.threadReplay(missionId, 0);

    await assert.rejects(reopened.threadReplay(extraThreadId, 0), /Thread no longer exists/);
    await reopened.close();

    const after = inspect(filename);

    assert.equal(after.version, schemaVersion);
    assert.deepEqual(after.tables, [], "the conversations table and its index are gone");
    assert.deepEqual(after.threads, [missionId], "only the main conversation stays");
    assert.deepEqual(after.runs, [mainRunId]);
    assert.deepEqual(after.eventThreads, [missionId]);
    assert.deepEqual(after.sessions, [], "an agent of another kind can't resume earlier sessions");
    assert.deepEqual(after.held, ["held-main"]);
    assert.deepEqual(after.attachments, [keptAttachmentId]);
    assert.deepEqual(after.agentMessages, []);

    assert.deepEqual(
      replay.events.map((item) => item.type),
      ["message-start", "message-delta", "message-end", "run-status"],
      "the main conversation keeps its messages and drops its conversation rows",
    );

    assert.equal(
      replay.events.find((item) => item.type === "message-delta")?.type === "message-delta" &&
        replay.events.find((item) => item.type === "message-delta")?.text,
      "Build the shelves.",
    );

    const { lead, dev, reviewer, sous } = after.instructions;

    assert.doesNotMatch(lead, /start_conversation|conversation's result/);
    assert.match(lead, /create_mission, naming that agent as its owner/);
    assert.match(lead, /update_tasks/);
    assert.match(lead, /ask Reviewer to review its Mission with message_agent/);
    assert.match(lead, /message_mission/);
    assert.ok(dev.startsWith(oldDev) && dev.includes("own the Missions Lead starts"));
    assert.match(reviewer, /usually a Mission another agent owns/);
    assert.equal(sous, edited, "instructions a user wrote stay as they are");

    await (await openDatabase(filename)).close();
    assert.deepEqual(inspect(filename), after, "reopening changes nothing more");
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-retired-conversations-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("retired conversations migration: ok");
