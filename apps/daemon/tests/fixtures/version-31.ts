import type Sqlite from "better-sqlite3";

export function restoreVersion31(db: Sqlite.Database): void {
  db.exec(`DROP INDEX IF EXISTS provider_accounts_order;
    ALTER TABLE provider_accounts RENAME TO pi_credentials;
    CREATE INDEX pi_credentials_order ON pi_credentials(agent_account_id, provider_id, position);
    ALTER TABLE plugin_packages RENAME TO pi_packages;
    UPDATE agent_accounts SET harness_id = 'pi' WHERE harness_id = 'chef';
    UPDATE missions SET harness_id = 'pi' WHERE harness_id = 'chef';
    UPDATE bots SET harness_id = 'pi' WHERE harness_id = 'chef';
    PRAGMA user_version = 31;`);
}
