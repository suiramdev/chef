import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion12 } from "./claude-era-database";

// SAFETY: the layout older Chef versions stored with each Mission; only seeded legacy databases carry it.
const legacyLayout =
  '{"rootId":"thread","panes":[{"id":"thread","kind":"thread","repositoryId":null,"sessionId":null}],"groups":[{"id":"thread","tabIds":["thread"],"activeTabId":"thread"}],"splits":[]}';

const projectId = randomUUID();
const codexAccountId = randomUUID();
const customAccountId = randomUUID();
const codexMissionId = randomUUID();
const customMissionId = randomUUID();
const claudeMissionId = randomUUID();
const terminalMissionId = randomUUID();
const codexRunId = randomUUID();
const claudeRunId = randomUUID();
const claudeSessionId = randomUUID();
const createdAt = "2026-10-06T12:00:00.000Z";

const userMessageId = randomUUID();
const assistantMessageId = randomUUID();

const codexHistory: ThreadEvent[] = (
  [
    { type: "message-start", messageId: userMessageId, role: "user" },
    { type: "message-delta", messageId: userMessageId, text: "Plan the pantry." },
    { type: "message-start", messageId: assistantMessageId, role: "assistant" },
    { type: "message-delta", messageId: assistantMessageId, text: "Flour, then rice." },
    { type: "run-status", status: "completed", message: null },
  ] as const
).map((event, index) => ({
  ...event,
  missionId: codexMissionId,
  runId: codexRunId,
  sequence: index + 1,
  createdAt,
}));

const claudeCheckpoint = JSON.stringify({ sessionId: claudeSessionId, at: "turn-1" });

const bot = (id: string, name: string, harnessId: string, agentAccountId: string | null) => ({
  id,
  name,
  title: `${name} cook`,
  description: "Keeps the kitchen running.",
  instructions: "You keep the kitchen running.",
  image: null,
  avatar: null,
  harnessId,
  agentAccountId,
  model: "gpt-5",
  effort: "high",
  approvalMode: "ask",
  skills: { type: "all" },
  mcpServers: [],
  availability: { type: "everywhere" },
  position: 0,
  createdAt,
  archivedAt: null,
});

const codexBot = bot(randomUUID(), "Sous", "codex", codexAccountId);
const customBot = { ...bot(randomUUID(), "Pastry", "custom-acp", null), position: 1 };

const Names = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ name: Schema.String })));
const Text = Schema.decodeUnknownSync(Schema.String);
const Count = Schema.decodeUnknownSync(Schema.Number);

// SAFETY: reproduces the version 8 schema (custom ACP column and index predicate) with accounts, Missions, bots and settings of engines Chef no longer runs.
function seedVersion8(filename: string) {
  const db = new Sqlite(filename);

  const claudeAccountId = restoreVersion12(db);

  db.exec(`ALTER TABLE agent_accounts ADD COLUMN engine_config TEXT;
    DROP INDEX agent_accounts_default;
    CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id)
      WHERE config_directory IS NULL AND harness_id <> 'custom-acp';
    PRAGMA user_version = 8;`);

  const account = db.prepare(
    "INSERT INTO agent_accounts (id, harness_id, name, config_directory, enabled, engine_config) VALUES (?, ?, ?, NULL, 1, ?)",
  );

  account.run(codexAccountId, "codex", "Codex default", null);
  account.run(customAccountId, "custom-acp", "Gemini", '{"command":"gemini","args":[],"env":{}}');

  for (const id of [codexAccountId, customAccountId]) {
    db.prepare(
      "INSERT INTO agent_account_settings (agent_account_id, binary_path, launch_arguments, default_model) VALUES (?, '/opt/agent', '[]', 'gpt-5')",
    ).run(id);

    db.prepare(
      "INSERT INTO agent_account_models (agent_account_id, model_id, position, name, custom, favorite, enabled) VALUES (?, 'gpt-5', 0, NULL, 0, 1, 1)",
    ).run(id);
  }

  db.prepare("INSERT INTO projects (id, name) VALUES (?, ?)").run(projectId, "Pantry");

  const mission = db.prepare(
    `INSERT INTO missions (id, project_id, name, mode, harness_id, agent_account_id, model, effort,
      fast_mode, approval_mode, plan_mode, resume_token, layout_json, last_activity_at, last_read_at)
      VALUES (?, ?, ?, 'checkout', ?, ?, ?, ?, 0, 'auto', 0, ?, ?, ?, ?)`,
  );

  const thread = db.prepare(
    `INSERT INTO threads (id, mission_id, created_at, resume_token, last_activity_at, last_read_at)
      VALUES (?, ?, ?, ?, ?, ?)`,
  );

  const layout = legacyLayout;
  const codexToken = JSON.stringify({ engine: "codex", value: randomUUID(), cwd: "/tmp/pantry" });
  const claudeToken = JSON.stringify({
    engine: "claude",
    value: claudeSessionId,
    cwd: "/tmp/pantry",
  });

  mission.run(
    codexMissionId,
    projectId,
    "Codex pantry",
    "codex",
    codexAccountId,
    "gpt-5-codex",
    "high",
    codexToken,
    layout,
    createdAt,
    createdAt,
  );

  mission.run(
    customMissionId,
    projectId,
    "Custom pantry",
    "custom-acp",
    customAccountId,
    "gpt-5",
    null,
    null,
    layout,
    createdAt,
    createdAt,
  );

  mission.run(
    claudeMissionId,
    projectId,
    "Claude pantry",
    "claude",
    claudeAccountId,
    "opus",
    "max",
    claudeToken,
    layout,
    createdAt,
    createdAt,
  );

  mission.run(
    terminalMissionId,
    projectId,
    "Terminal pantry",
    null,
    null,
    null,
    null,
    null,
    layout,
    createdAt,
    createdAt,
  );

  thread.run(codexMissionId, codexMissionId, createdAt, codexToken, createdAt, createdAt);
  thread.run(customMissionId, customMissionId, createdAt, null, createdAt, createdAt);
  thread.run(claudeMissionId, claudeMissionId, createdAt, claudeToken, createdAt, createdAt);

  const run = db.prepare(
    "INSERT INTO thread_runs (id, mission_id, thread_id, status, checkpoint) VALUES (?, ?, ?, 'completed', ?)",
  );

  run.run(
    codexRunId,
    codexMissionId,
    codexMissionId,
    JSON.stringify({ sessionId: randomUUID(), at: "turn-1" }),
  );

  run.run(claudeRunId, claudeMissionId, claudeMissionId, claudeCheckpoint);

  const event = db.prepare(
    "INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event) VALUES (?, ?, ?, ?, ?)",
  );

  for (const stored of codexHistory)
    event.run(codexMissionId, codexMissionId, codexRunId, stored.sequence, JSON.stringify(stored));

  const insertBot = db.prepare(
    `INSERT INTO bots (id, name, title, description, instructions, image, harness_id, agent_account_id,
      model, effort, approval_mode, skills_json, mcp_servers_json, availability_json, position, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, ?)`,
  );

  for (const stored of [codexBot, customBot])
    insertBot.run(
      stored.id,
      stored.name,
      stored.title,
      stored.description,
      stored.instructions,
      stored.harnessId,
      stored.agentAccountId,
      stored.model,
      stored.effort,
      stored.approvalMode,
      JSON.stringify(stored.availability),
      stored.position,
      stored.createdAt,
    );

  db.prepare(
    "INSERT INTO brigade_settings (singleton, default_bot_id) VALUES (1, ?) ON CONFLICT(singleton) DO UPDATE SET default_bot_id = excluded.default_bot_id",
  ).run(codexBot.id);

  db.prepare(
    "INSERT INTO rephrase_settings (singleton, settings) VALUES (1, ?) ON CONFLICT(singleton) DO UPDATE SET settings = excluded.settings",
  ).run(
    JSON.stringify({
      enabled: true,
      agentAccountId: codexAccountId,
      model: "gpt-5",
      effort: "high",
      includeImages: false,
      instructions: "Keep it short.",
    }),
  );

  db.close();
}

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const shape = {
    version: db.pragma("user_version", { simple: true }),
    accountColumns: Names(db.pragma("table_info(agent_accounts)")).map(({ name }) => name),
    defaultIndex: Text(
      db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?")
        .pluck()
        .get("agent_accounts_default"),
    ),
    orphanedRows: Count(
      db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM agent_account_settings
              WHERE agent_account_id NOT IN (SELECT id FROM agent_accounts))
            + (SELECT COUNT(*) FROM agent_account_models
              WHERE agent_account_id NOT IN (SELECT id FROM agent_accounts))`,
        )
        .pluck()
        .get(),
    ),
    foreignKeyViolations: db.pragma("foreign_key_check"),
  };

  db.close();

  return shape;
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-removed-engines-migration-"))),
    (directory) =>
      attempt(async () => {
        const filename = path.join(directory, "chef.sqlite");
        await (await openDatabase(filename)).close();
        seedVersion8(filename);

        const database = await openDatabase(filename);
        const migrated = await database.snapshot();
        const shape = inspect(filename);

        assert.equal(shape.version, schemaVersion);
        assert.ok(!shape.accountColumns.includes("engine_config"), "the custom ACP column is gone");
        assert.ok(!shape.accountColumns.includes("enabled"), "the account toggle column is gone");
        assert.doesNotMatch(shape.defaultIndex, /harness_id\s*<>/);
        assert.doesNotMatch(shape.defaultIndex, /WHERE/);
        assert.equal(shape.orphanedRows, 0, "removed accounts leave no settings or models");
        assert.deepEqual(shape.foreignKeyViolations, []);

        assert.deepEqual(
          migrated.agentAccounts.map(({ harnessId }) => harnessId),
          ["chef"],
        );

        const piAccountId = migrated.agentAccounts[0]!.id;

        assert.deepEqual(
          migrated.agentAccountSettings.map((settings) => settings.agentAccountId),
          [piAccountId],
        );

        const mission = (id: string) => migrated.missions.find((item) => item.id === id);

        for (const id of [codexMissionId, customMissionId, claudeMissionId])
          assert.deepEqual(
            {
              harnessId: mission(id)?.harnessId,
              agentAccountId: mission(id)?.agentAccountId,
              model: mission(id)?.model,
              effort: mission(id)?.effort,
              approvalMode: mission(id)?.approvalMode,
            },
            {
              harnessId: "chef",
              agentAccountId: piAccountId,
              model: null,
              effort: null,
              approvalMode: "auto",
            },
            "a Mission of a removed engine continues on the default Pi account",
          );

        assert.equal(await database.threadSession(codexMissionId), null);
        assert.equal(await database.threadSession(claudeMissionId), null);
        assert.deepEqual(
          (await database.threadReplay(codexMissionId, 0)).events,
          codexHistory,
          "the Mission's history stays readable",
        );

        assert.equal(mission(terminalMissionId)?.harnessId, null, "a terminal Mission stays one");
        assert.equal(mission(terminalMissionId)?.agentAccountId, null);

        const moved = (seeded: typeof codexBot) => ({
          ...seeded,
          harnessId: "chef",
          agentAccountId: piAccountId,
          model: null,
          effort: null,
        });

        assert.deepEqual(migrated.bots, [moved(codexBot), moved(customBot)]);
        assert.equal(migrated.defaultBotId, codexBot.id);
        assert.deepEqual(migrated.rephraseSettings, {
          enabled: true,
          model: null,
          effort: null,
          automatic: false,
          includeImages: false,
          instructions: "Keep it short.",
        });

        await database.close();

        const reopened = await openDatabase(filename);

        assert.deepEqual(await reopened.snapshot(), migrated, "reopening changes nothing");
        assert.equal(inspect(filename).version, schemaVersion);

        const continued = await reopened.beginThreadRun(
          mission(codexMissionId)!,
          randomUUID(),
          "Restock the rice.",
          false,
          { mentions: [], attachmentIds: [] },
        );

        assert.equal(
          continued.find((event) => event.type === "message-delta")?.text,
          "Restock the rice.",
          "the next message starts on Pi",
        );

        await reopened.close();
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write("Version 8 database moved its removed engines onto Pi.\n");
