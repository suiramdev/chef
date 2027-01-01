import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";

const missionId = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const userId = "0f1e2d3c-4b5a-4968-8776-655443322110";
const deviceId = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
const tokenHash = "a".repeat(64);

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .pluck()
    .all();

  const columns = (table: string) =>
    db.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(table);

  const shape = {
    tables,
    devices: columns("devices"),
    missions: columns("missions"),
    drafts: columns("drafts"),
  };

  db.close();

  return shape;
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    const accounts = new Sqlite(filename);

    accounts.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
        created_at TEXT NOT NULL,
        removed_at TEXT
      );
      CREATE TABLE user_invites (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
        secret_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );
      ALTER TABLE devices ADD COLUMN user_id TEXT REFERENCES users(id);
      ALTER TABLE missions ADD COLUMN created_by TEXT;
      ALTER TABLE drafts ADD COLUMN created_by TEXT;
    `);

    accounts
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, role, created_at)
        VALUES (?, 'ada@example.com', 'Ada', 'scrypt', 'member', '2026-12-01T09:00:00.000Z')`,
      )
      .run(userId);

    accounts
      .prepare(
        `INSERT INTO devices (id, name, scopes, client_kind, platform, token_hash, created_at, user_id)
        VALUES (?, 'Ada''s phone', '["read","operate","git","terminal"]', 'mobile', 'ios', ?,
          '2026-12-01T09:00:00.000Z', ?)`,
      )
      .run(deviceId, tokenHash, userId);

    accounts
      .prepare(
        `INSERT INTO missions (id, name, mode, harness_id, approval_mode, last_activity_at, created_by)
        VALUES (?, 'Shelves', 'checkout', 'chef', 'auto', '2026-12-01T09:00:00.000Z', ?)`,
      )
      .run(missionId, userId);

    accounts.close();

    const reopened = await openDatabase(filename);
    const mission = (await reopened.snapshot()).missions.find((item) => item.id === missionId);
    const device = await reopened.deviceByTokenHash(tokenHash);

    await reopened.createDevice(
      {
        id: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e",
        name: "Laptop",
        scopes: ["admin"],
        clientKind: "desktop",
        platform: null,
        createdAt: "2026-12-02T09:00:00.000Z",
        lastSeenAt: null,
        lastSeenIp: null,
        revokedAt: null,
      },
      "b".repeat(64),
    );

    assert.equal((await reopened.devices()).length, 2, "a device pairs after the migration");
    await reopened.close();

    const migrated = inspect(filename);

    assert.equal(mission?.name, "Shelves", "the mission an account started is kept");
    assert.equal(device?.id, deviceId, "a device paired by an account keeps its token");
    assert.deepEqual(device?.scopes, ["read", "operate", "git", "terminal"]);
    assert.ok(!migrated.tables.includes("users"));
    assert.ok(!migrated.tables.includes("user_invites"));
    assert.ok(!migrated.devices.includes("user_id"));
    assert.ok(!migrated.missions.includes("created_by"));
    assert.ok(!migrated.drafts.includes("created_by"));

    await (await openDatabase(filename)).close();
    assert.deepEqual(inspect(filename), migrated, "opening again changes nothing");
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-accounts-removal-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("accounts removal migration: ok");
