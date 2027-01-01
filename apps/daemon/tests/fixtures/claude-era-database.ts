import { randomUUID } from "node:crypto";

import type Sqlite from "better-sqlite3";

import { restoreVersion31 } from "./version-31";

// SAFETY: version 13 dropped the Claude columns, the partial default-account index and the Claude default account that version 2 seeded, and version 14 dropped the account toggle, so a test that rewinds a freshly opened database puts them back as version 12 left them (thread_runs.checkpoint needs no restoring: a fresh database keeps it for Pi's rewind points); Pi accounts were only ever added by the user.
export function restoreVersion12(db: Sqlite.Database): string {
  const claudeAccountId = randomUUID();

  restoreVersion31(db);

  db.exec(`DELETE FROM agent_account_settings WHERE agent_account_id IN (
      SELECT id FROM agent_accounts WHERE harness_id = 'pi');
    DELETE FROM agent_account_models WHERE agent_account_id IN (
      SELECT id FROM agent_accounts WHERE harness_id = 'pi');
    DROP TABLE pi_credentials;
    CREATE TABLE pi_credentials (
      agent_account_id TEXT NOT NULL REFERENCES agent_accounts(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('api_key', 'oauth')),
      sealed TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (agent_account_id, provider_id)
    );
    DELETE FROM agent_accounts WHERE harness_id = 'pi';
    DROP INDEX agent_accounts_default;
    ALTER TABLE agent_accounts ADD COLUMN config_directory TEXT;
    ALTER TABLE agent_accounts ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1));
    CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id)
      WHERE config_directory IS NULL;
    ALTER TABLE agent_account_settings ADD COLUMN binary_path TEXT;
    ALTER TABLE agent_account_settings ADD COLUMN launch_arguments TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE agent_account_settings ADD COLUMN auto_compact_window INTEGER;
    ALTER TABLE missions ADD COLUMN fast_mode INTEGER NOT NULL DEFAULT 0 CHECK (fast_mode IN (0, 1));
    ALTER TABLE missions ADD COLUMN plan_mode INTEGER NOT NULL DEFAULT 0 CHECK (plan_mode IN (0, 1));
    PRAGMA user_version = 12;`);

  db.prepare(
    "INSERT INTO agent_accounts (id, harness_id, name, config_directory, enabled) VALUES (?, 'claude', 'Claude Code default', NULL, 1)",
  ).run(claudeAccountId);

  return claudeAccountId;
}
