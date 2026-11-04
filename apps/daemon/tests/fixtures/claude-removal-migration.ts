import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { defaultThreadLayout, type ConversationEvent } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/errors";
import { restoreVersion11 } from "./claude-era-database";

const mode = process.argv[2];
const withPi = mode === "pi";

const projectId = randomUUID();
const profileAccountId = randomUUID();
const piAccountId = randomUUID();
const claudeThreadId = randomUUID();
const profileThreadId = randomUUID();
const piThreadId = randomUUID();
const piSessionId = randomUUID();
const firstRunId = randomUUID();
const rewoundRunId = randomUUID();
const rewoundChildRunId = randomUUID();
const lastRunId = randomUUID();
const createdAt = "2026-10-20T09:00:00.000Z";
const plan = "1. Sort the shelves.\n2. Label the jars.";

const Names = Schema.decodeUnknownSync(Schema.Array(Schema.String));
const Count = Schema.decodeUnknownSync(Schema.Number);

const identity = (runId: string, sequence: number) => ({
  threadId: claudeThreadId,
  runId,
  sequence,
  createdAt,
});

const firstPrompt = randomUUID();
const firstAnswer = randomUUID();
const rewoundPrompt = randomUUID();
const lastPrompt = randomUUID();

const planApproval: ConversationEvent = {
  ...identity(firstRunId, 4),
  type: "approval-requested",
  approvalId: `${firstRunId}:plan`,
  toolName: "ExitPlanMode",
  callId: "plan-exit",
  input: JSON.stringify({ plan }),
};

const keptHistory: ConversationEvent[] = [
  { ...identity(firstRunId, 1), type: "message-start", messageId: firstPrompt, role: "user" },
  { ...identity(firstRunId, 2), type: "message-delta", messageId: firstPrompt, text: "Tidy up." },
  { ...identity(firstRunId, 3), type: "message-end", messageId: firstPrompt },
  planApproval,
  {
    ...identity(firstRunId, 5),
    type: "approval-resolved",
    approvalId: `${firstRunId}:plan`,
    decision: "allow",
  },
  { ...identity(firstRunId, 6), type: "message-start", messageId: firstAnswer, role: "assistant" },
  { ...identity(firstRunId, 7), type: "message-delta", messageId: firstAnswer, text: "Sorted." },
  { ...identity(firstRunId, 8), type: "run-status", status: "completed", message: null },
  { ...identity(lastRunId, 15), type: "message-start", messageId: lastPrompt, role: "user" },
  { ...identity(lastRunId, 16), type: "message-delta", messageId: lastPrompt, text: "Bake rice." },
  { ...identity(lastRunId, 17), type: "run-status", status: "completed", message: null },
];

const rewoundHistory: ConversationEvent[] = [
  { ...identity(rewoundRunId, 9), type: "message-start", messageId: rewoundPrompt, role: "user" },
  {
    ...identity(rewoundRunId, 10),
    type: "message-delta",
    messageId: rewoundPrompt,
    text: "Bake bread.",
  },
  {
    ...identity(rewoundChildRunId, 11),
    type: "run-started",
    parentRunId: rewoundRunId,
    task: "Read the label",
    tools: [],
  },
  { ...identity(rewoundChildRunId, 12), type: "run-status", status: "completed", message: null },
  { ...identity(rewoundRunId, 13), type: "run-status", status: "completed", message: null },
];

const storedHistory = [
  ...keptHistory.map((event) => (event === planApproval ? { ...event, plan } : event)),
  ...rewoundHistory,
  {
    ...identity(rewoundRunId, 14),
    type: "conversation-rewound",
    runIds: [rewoundRunId, rewoundChildRunId],
  },
];

const bot = (name: string, harnessId: string, agentAccountId: string, position: number) => ({
  id: randomUUID(),
  name,
  title: `${name} cook`,
  description: "Keeps the kitchen running.",
  instructions: "You keep the kitchen running.",
  image: null,
  harnessId,
  agentAccountId,
  model: harnessId === "pi" ? "anthropic/claude-sonnet-4-5" : "opus",
  effort: harnessId === "pi" ? "high" : "max",
  approvalMode: "ask",
  skills: [],
  mcpServers: [],
  availability: { type: "everywhere" },
  position,
  createdAt,
  archivedAt: null,
});

const claudeBot = bot("Sous", "claude", profileAccountId, 0);
const piBot = bot("Pastry", "pi", piAccountId, 1);

// SAFETY: reproduces what a Claude-era Chef stored: the default Claude account and a profile account with CLI runtime settings and models, Threads in fast and plan mode with a rewound run and a plan approval in their history, a Claude bot, and rephrase settings on Claude; version 11 may also hold a Pi account the user added, version 10 has no MCP tables yet.
function seedClaudeEra(filename: string) {
  const db = new Sqlite(filename);
  const claudeAccountId = restoreVersion11(db);

  db.prepare(
    "INSERT INTO agent_accounts (id, harness_id, name, config_directory, enabled) VALUES (?, 'claude', 'Work', ?, 1)",
  ).run(profileAccountId, path.join(path.dirname(filename), "agent-accounts", profileAccountId));

  for (const id of [claudeAccountId, profileAccountId]) {
    db.prepare(
      `INSERT INTO agent_account_settings (agent_account_id, binary_path, launch_arguments,
        auto_compact_window, default_model, default_effort, title_model)
        VALUES (?, '/opt/claude/bin/claude', '["--verbose"]', 400000, 'opus', 'max', 'haiku')`,
    ).run(id);

    db.prepare(
      "INSERT INTO agent_account_models (agent_account_id, model_id, position, name, custom, favorite, enabled) VALUES (?, 'claude-opus-4-5', 0, NULL, 0, 1, 1)",
    ).run(id);
  }

  if (withPi) {
    db.prepare(
      "INSERT INTO agent_accounts (id, harness_id, name, config_directory, enabled) VALUES (?, 'pi', 'My Pi', NULL, 1)",
    ).run(piAccountId);

    db.prepare(
      `INSERT INTO agent_account_settings (agent_account_id, default_model, default_effort, title_model)
        VALUES (?, 'anthropic/claude-sonnet-4-5', 'high', 'anthropic/claude-haiku-4-5')`,
    ).run(piAccountId);

    db.prepare(
      "INSERT INTO agent_account_models (agent_account_id, model_id, position, name, custom, favorite, enabled) VALUES (?, 'anthropic/claude-sonnet-4-5', 0, NULL, 0, 1, 1)",
    ).run(piAccountId);

    db.prepare(
      "INSERT INTO pi_credentials (agent_account_id, provider_id, type, sealed, updated_at) VALUES (?, 'anthropic', 'api_key', 'sealed-key', ?)",
    ).run(piAccountId, createdAt);
  }

  db.prepare("INSERT INTO projects (id, name) VALUES (?, ?)").run(projectId, "Pantry");

  const thread = db.prepare(
    `INSERT INTO threads (id, project_id, name, mode, harness_id, agent_account_id, model, effort,
      fast_mode, approval_mode, plan_mode, resume_token, layout_json, last_activity_at, last_read_at)
      VALUES (?, ?, ?, 'checkout', ?, ?, ?, ?, ?, 'auto', ?, ?, ?, ?, ?)`,
  );

  const layout = JSON.stringify(defaultThreadLayout);
  const claudeToken = (value: string) =>
    JSON.stringify({ engine: "claude", value, cwd: "/tmp/pantry", resumeAt: randomUUID() });

  thread.run(
    claudeThreadId,
    projectId,
    "Claude pantry",
    "claude",
    claudeAccountId,
    "opus",
    "max",
    1,
    1,
    claudeToken(randomUUID()),
    layout,
    createdAt,
    createdAt,
  );

  thread.run(
    profileThreadId,
    projectId,
    "Profile pantry",
    "claude",
    profileAccountId,
    "sonnet",
    "low",
    0,
    1,
    claudeToken(randomUUID()),
    layout,
    createdAt,
    createdAt,
  );

  const run = db.prepare(
    "INSERT INTO conversation_runs (id, thread_id, status, parent_run_id, checkpoint) VALUES (?, ?, 'completed', ?, ?)",
  );

  run.run(firstRunId, claudeThreadId, null, JSON.stringify({ sessionId: randomUUID(), at: "t1" }));
  run.run(
    rewoundRunId,
    claudeThreadId,
    null,
    JSON.stringify({ sessionId: randomUUID(), at: "t2" }),
  );

  run.run(rewoundChildRunId, claudeThreadId, rewoundRunId, null);
  run.run(lastRunId, claudeThreadId, null, JSON.stringify({ sessionId: randomUUID(), at: "t3" }));

  const event = db.prepare(
    "INSERT INTO conversation_events (thread_id, run_id, sequence, event) VALUES (?, ?, ?, ?)",
  );

  for (const stored of storedHistory)
    event.run(claudeThreadId, stored.runId, stored.sequence, JSON.stringify(stored));

  const insertBot = db.prepare(
    `INSERT INTO bots (id, name, title, description, instructions, image, harness_id, agent_account_id,
      model, effort, approval_mode, skills_json, mcp_servers_json, availability_json, position, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, ?)`,
  );

  for (const stored of withPi ? [claudeBot, piBot] : [claudeBot])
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
  ).run(claudeBot.id);

  db.prepare(
    "INSERT INTO rephrase_settings (singleton, settings) VALUES (1, ?) ON CONFLICT(singleton) DO UPDATE SET settings = excluded.settings",
  ).run(
    JSON.stringify({
      enabled: true,
      agentAccountId: profileAccountId,
      model: "haiku",
      effort: "low",
      includeImages: true,
      instructions: "Keep it short.",
    }),
  );

  if (withPi)
    thread.run(
      piThreadId,
      projectId,
      "Pi pantry",
      "pi",
      piAccountId,
      "anthropic/claude-sonnet-4-5",
      "high",
      0,
      0,
      JSON.stringify({ engine: "pi", value: piSessionId, cwd: "/tmp/pantry" }),
      layout,
      createdAt,
      createdAt,
    );
  else
    db.exec(`DROP TABLE mcp_oauth_credentials;
      DROP TABLE mcp_servers;
      PRAGMA user_version = 10;`);

  db.close();

  return claudeAccountId;
}

const dropped = {
  threads: ["fast_mode", "plan_mode"],
  conversation_runs: ["checkpoint"],
  agent_accounts: ["config_directory"],
  agent_account_settings: ["binary_path", "launch_arguments", "auto_compact_window"],
};

function inspect(filename: string, claudeAccountIds: ReadonlyArray<string>) {
  const db = new Sqlite(filename);
  const columns = db.prepare("SELECT name FROM pragma_table_info(?)").pluck();
  const rowsOf = (table: string) =>
    Count(
      db
        .prepare(
          `SELECT COUNT(*) FROM ${table} WHERE agent_account_id IN (${claudeAccountIds.map(() => "?").join(", ")})`,
        )
        .pluck()
        .get(...claudeAccountIds),
    );

  const shape = {
    version: db.pragma("user_version", { simple: true }),
    droppedColumns: Object.entries(dropped).flatMap(([table, names]) =>
      Names(columns.all(table)).filter((name) => names.includes(name)),
    ),
    claudeRows: {
      accounts: Count(
        db.prepare("SELECT COUNT(*) FROM agent_accounts WHERE harness_id <> 'pi'").pluck().get(),
      ),
      settings: rowsOf("agent_account_settings"),
      models: rowsOf("agent_account_models"),
      credentials: rowsOf("pi_credentials"),
    },
    piCredentials: Count(db.prepare("SELECT COUNT(*) FROM pi_credentials").pluck().get()),
    storedPlans: Count(
      db
        .prepare(
          "SELECT COUNT(*) FROM conversation_events WHERE json_type(event, '$.plan') IS NOT NULL",
        )
        .pluck()
        .get(),
    ),
    foreignKeyViolations: db.pragma("foreign_key_check"),
  };

  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO agent_accounts (id, harness_id, name, enabled) VALUES (?, 'pi', 'Second Pi', 1)",
        )
        .run(randomUUID()),
    { code: "SQLITE_CONSTRAINT_UNIQUE" },
    "the database holds a single Pi account",
  );

  db.close();

  return shape;
}

const migrated = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();
    const claudeAccountId = seedClaudeEra(filename);
    const claudeAccountIds = [claudeAccountId, profileAccountId];

    const database = await openDatabase(filename);
    const snapshot = await database.snapshot();
    const [pi, ...others] = snapshot.agentAccounts;

    assert.ok(pi, "a Pi account exists");
    assert.deepEqual(others, [], "exactly one account remains");
    assert.deepEqual(
      { harnessId: pi.harnessId, enabled: pi.enabled },
      { harnessId: "pi", enabled: true },
    );

    if (withPi)
      assert.deepEqual(
        { id: pi.id, name: pi.name },
        { id: piAccountId, name: "My Pi" },
        "the user's Pi account is reused",
      );

    assert.deepEqual(inspect(filename, claudeAccountIds), {
      version: 12,
      droppedColumns: [],
      claudeRows: { accounts: 0, settings: 0, models: 0, credentials: 0 },
      piCredentials: withPi ? 1 : 0,
      storedPlans: 0,
      foreignKeyViolations: [],
    });

    assert.deepEqual(
      snapshot.agentAccountSettings.map(({ agentAccountId }) => agentAccountId),
      [pi.id],
      "only the Pi account keeps settings",
    );

    if (withPi)
      assert.deepEqual(snapshot.agentAccountSettings[0], {
        agentAccountId: piAccountId,
        models: [
          {
            id: "anthropic/claude-sonnet-4-5",
            name: null,
            custom: false,
            favorite: true,
            enabled: true,
          },
        ],
        defaultModel: "anthropic/claude-sonnet-4-5",
        defaultEffort: "high",
        titleModel: "anthropic/claude-haiku-4-5",
      });

    const threadState = (id: string) => {
      const thread = snapshot.threads.find((item) => item.id === id);

      return {
        harnessId: thread?.harnessId,
        agentAccountId: thread?.agentAccountId,
        model: thread?.model,
        effort: thread?.effort,
        approvalMode: thread?.approvalMode,
      };
    };

    for (const id of [claudeThreadId, profileThreadId]) {
      assert.deepEqual(
        threadState(id),
        {
          harnessId: "pi",
          agentAccountId: pi.id,
          model: null,
          effort: null,
          approvalMode: "auto",
        },
        "a Claude Thread continues on the Pi account without a Claude model or effort",
      );

      assert.equal(await database.conversationSession(id), null, "in a fresh session");
    }

    assert.deepEqual(
      (await database.conversationReplay(claudeThreadId, 0)).events,
      keptHistory,
      "the history stays readable without the rewound runs, the rewind marker or the plan",
    );

    if (withPi) {
      assert.deepEqual(threadState(piThreadId), {
        harnessId: "pi",
        agentAccountId: piAccountId,
        model: "anthropic/claude-sonnet-4-5",
        effort: "high",
        approvalMode: "auto",
      });

      assert.deepEqual(await database.conversationSession(piThreadId), {
        sessionId: piSessionId,
        cwd: "/tmp/pantry",
      });
    }

    assert.deepEqual(
      snapshot.bots,
      [
        { ...claudeBot, harnessId: "pi", agentAccountId: pi.id, model: null, effort: null },
        ...(withPi ? [piBot] : []),
      ],
      "the Claude bot moves to Pi and a Pi bot stays as it was",
    );

    assert.equal(snapshot.defaultBotId, claudeBot.id);
    assert.deepEqual(snapshot.rephraseSettings, {
      enabled: true,
      agentAccountId: null,
      model: null,
      effort: null,
      includeImages: true,
      instructions: "Keep it short.",
    });

    await database.close();

    const rewind = new Sqlite(filename);
    rewind.pragma("user_version = 11");
    rewind.close();

    const reopened = await openDatabase(filename);

    assert.deepEqual(
      await reopened.snapshot(),
      snapshot,
      "running version 12 again changes nothing",
    );

    assert.deepEqual((await reopened.conversationReplay(claudeThreadId, 0)).events, keptHistory);

    const thread = snapshot.threads.find((item) => item.id === claudeThreadId)!;
    const continued = await reopened.beginConversationRun(
      thread,
      randomUUID(),
      "Restock the rice.",
      false,
      { mentions: [], attachmentIds: [] },
    );

    assert.deepEqual(
      (await reopened.conversationReplay(claudeThreadId, 0)).events,
      [...keptHistory, ...continued],
      "the next message follows the kept history",
    );

    await reopened.close();

    assert.equal(inspect(filename, claudeAccountIds).version, 12);
  });

const fresh = (filename: string) =>
  attempt(async () => {
    const database = await openDatabase(filename);
    const { agentAccounts } = await database.snapshot();
    await database.close();

    assert.deepEqual(
      agentAccounts.map(({ harnessId, enabled }) => ({ harnessId, enabled })),
      [{ harnessId: "pi", enabled: true }],
      "a fresh database starts with one usable Pi account",
    );

    assert.deepEqual(inspect(filename, [randomUUID()]), {
      version: 12,
      droppedColumns: [],
      claudeRows: { accounts: 0, settings: 0, models: 0, credentials: 0 },
      piCredentials: 0,
      storedPlans: 0,
      foreignKeyViolations: [],
    });

    const reopened = await openDatabase(filename);
    assert.deepEqual((await reopened.snapshot()).agentAccounts, agentAccounts);
    await reopened.close();
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-claude-removal-migration-"))),
    (directory) => {
      const filename = path.join(directory, "chef.sqlite");

      return mode === "fresh" ? fresh(filename) : migrated(filename);
    },
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write(`Claude removal migration (${mode}) ends on one Pi account.\n`);
