import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion12 } from "./claude-era-database";
import { rewindToLegacyNames } from "./legacy-names";

const projectId = randomUUID();
const missionId = randomUUID();
const sessionId = randomUUID();
const sessionCwd = "/tmp/chef-native-session";

const Text = Schema.decodeUnknownSync(Schema.String);
const Count = Schema.decodeUnknownSync(Schema.Number);
const Names = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ name: Schema.String })));

const ResumeToken = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      engine: Schema.String,
      value: Schema.String,
      cwd: Schema.NullOr(Schema.String),
    }),
  ),
);

function rewindToVersion5(filename: string) {
  const db = new Sqlite(filename);

  const claude = restoreVersion12(db);

  rewindToLegacyNames(db);

  db.exec(`PRAGMA foreign_keys = OFF;
    CREATE TABLE agent_accounts_old (
      id TEXT PRIMARY KEY,
      harness_id TEXT NOT NULL CHECK (harness_id IN ('claude')),
      name TEXT NOT NULL,
      config_directory TEXT,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      UNIQUE (harness_id, name)
    );
    INSERT INTO agent_accounts_old SELECT id, harness_id, name, config_directory, enabled FROM agent_accounts;
    DROP TABLE agent_accounts;
    ALTER TABLE agent_accounts_old RENAME TO agent_accounts;
    CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id) WHERE config_directory IS NULL;
    DROP INDEX conversation_events_type;
    ALTER TABLE threads DROP COLUMN resume_token;
    PRAGMA user_version = 5;`);

  db.prepare("INSERT INTO projects (id, name) VALUES (?, ?)").run(projectId, "Existing project");
  db.prepare(
    `INSERT INTO threads (id, project_id, name, mode, harness_id, harness_session_id,
      harness_session_cwd, agent_account_id)
      VALUES (?, ?, 'Existing mission', 'checkout', 'claude', ?, ?, ?)`,
  ).run(missionId, projectId, sessionId, sessionCwd, claude);

  db.prepare(
    `INSERT INTO agent_account_settings (agent_account_id, binary_path, launch_arguments)
      VALUES (?, '/opt/claude', '["--verbose"]')`,
  ).run(claude);

  db.prepare(
    `INSERT INTO agent_account_models
      (agent_account_id, model_id, position, name, custom, favorite, enabled)
      VALUES (?, 'claude-custom', 0, 'Custom', 1, 1, 1)`,
  ).run(claude);

  db.close();

  return claude;
}

function inspect(filename: string) {
  const db = new Sqlite(filename);
  const accountsSql = Text(
    db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'agent_accounts'")
      .pluck()
      .get(),
  );

  const shape = {
    version: db.pragma("user_version", { simple: true }),
    accountColumns: db.pragma("table_info(agent_accounts)"),
    accountIndexes: db.pragma("index_list(agent_accounts)"),
    missionColumns: Names(db.pragma("table_info(missions)")).map(({ name }) => name),
    eventIndexes: Names(db.pragma("index_list(thread_events)")).map(({ name }) => name),
    foreignKeyViolations: db.pragma("foreign_key_check"),
  };

  const engineAccount = randomUUID();

  db.prepare(
    "INSERT INTO agent_accounts (id, harness_id, name) VALUES (?, 'next-engine', 'Next engine')",
  ).run(engineAccount);

  db.prepare("DELETE FROM agent_accounts WHERE id = ?").run(engineAccount);
  db.close();

  assert.doesNotMatch(accountsSql, /CHECK \(harness_id/);
  assert.equal(shape.version, schemaVersion);
  assert.ok(
    !Names(shape.accountColumns)
      .map(({ name }) => name)
      .includes("engine_config"),
  );

  assert.ok(shape.missionColumns.includes("resume_token"));
  assert.ok(shape.eventIndexes.includes("thread_events_type"));
  assert.deepEqual(shape.foreignKeyViolations, []);

  return shape;
}

const storedToken = (filename: string, id: string) => {
  const db = new Sqlite(filename, { readonly: true });
  const token = db.prepare("SELECT resume_token FROM threads WHERE id = ?").pluck().get(id);
  db.close();

  return ResumeToken(token);
};

const resumesPiSession = async (filename: string) => {
  const database = await openDatabase(filename);

  await database.setThreadSession(missionId, sessionId, sessionCwd);
  assert.deepEqual(await database.threadSession(missionId), {
    sessionId,
    cwd: sessionCwd,
    resumeAt: null,
  });

  await database.close();

  assert.deepEqual(storedToken(filename, missionId), {
    engine: "chef",
    value: sessionId,
    cwd: sessionCwd,
  });
};

const fresh = (filename: string) =>
  attempt(async () => {
    const database = await openDatabase(filename);
    await database.close();

    const shape = inspect(filename);

    const db = new Sqlite(filename);
    db.prepare("INSERT INTO projects (id, name) VALUES (?, ?)").run(projectId, "Fresh project");
    db.prepare(
      "INSERT INTO missions (id, project_id, name, mode, harness_id) VALUES (?, ?, 'Fresh mission', 'checkout', 'chef')",
    ).run(missionId, projectId);

    db.close();

    const reopened = await openDatabase(filename);
    assert.equal(await reopened.threadSession(missionId), null);
    await reopened.close();

    await resumesPiSession(filename);

    return shape;
  });

const migrated = (filename: string, freshShape: ReturnType<typeof inspect>) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();
    const claude = rewindToVersion5(filename);

    const database = await openDatabase(filename);
    const { agentAccounts, missions } = await database.snapshot();

    assert.equal(
      await database.threadSession(missionId),
      null,
      "a Claude session can't be resumed on Pi",
    );

    await database.close();

    const shape = inspect(filename);
    assert.deepEqual(shape.accountColumns, freshShape.accountColumns);
    assert.deepEqual(shape.accountIndexes, freshShape.accountIndexes);

    assert.deepEqual(
      agentAccounts.map(({ harnessId }) => harnessId),
      ["chef"],
    );

    assert.deepEqual(
      missions.map(({ id, harnessId, agentAccountId }) => ({ id, harnessId, agentAccountId })),
      [{ id: missionId, harnessId: "chef", agentAccountId: agentAccounts[0]?.id }],
      "the Claude Mission continues on the Pi account",
    );

    const db = new Sqlite(filename, { readonly: true });
    const leftovers = Count(
      db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM agent_account_settings WHERE agent_account_id = ?)
            + (SELECT COUNT(*) FROM agent_account_models WHERE agent_account_id = ?)`,
        )
        .pluck()
        .get(claude, claude),
    );

    db.close();

    assert.equal(leftovers, 0, "the Claude account leaves with its settings and models");

    await resumesPiSession(filename);
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-generic-engine-"))),
    (directory) =>
      fresh(path.join(directory, "fresh.sqlite")).pipe(
        Effect.flatMap((freshShape) =>
          process.argv[2] === "migrated"
            ? migrated(path.join(directory, "migrated.sqlite"), freshShape)
            : Effect.void,
        ),
      ),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write(
  process.argv[2] === "migrated"
    ? "Version 5 database migrated to generic engine accounts and resume tokens.\n"
    : "Fresh database has generic engine accounts and resume tokens.\n",
);
