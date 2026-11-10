import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import Sqlite from "better-sqlite3";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";

import * as SqliteClient from "../../../../packages/database/src/sqlite-client";
import { attempt, runPromise } from "../../src/shared/errors";

const memory = new Sqlite(":memory:");
const bundledVersion = String(memory.prepare("SELECT sqlite_version()").pluck().get());

memory.close();

const exercise = (filename: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const other = yield* Effect.acquireRelease(
      Effect.sync(() => new Sqlite(filename, { timeout: 0 })),
      (db) => Effect.sync(() => db.close()),
    );

    const [engine] = yield* sql<{ version: string }>`SELECT sqlite_version() AS version`;
    assert.equal(engine?.version, bundledVersion);

    const [journal] = yield* sql<{ journal_mode: string }>`PRAGMA journal_mode`;
    assert.equal(journal?.journal_mode, "wal");

    const [busy] = yield* sql<{ timeout: number }>`PRAGMA busy_timeout`;
    assert.equal(busy?.timeout, 5000);

    yield* sql`CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL)`;
    yield* sql`INSERT INTO items (name) VALUES (${"first"})`;

    const rows = yield* sql`SELECT id, name FROM items`;
    assert.deepEqual(rows, [{ id: 1, name: "first" }]);
    assert.equal(Object.getPrototypeOf(rows[0]), Object.prototype);

    const otherWriterStartsBesideDeferredBegin = () => {
      other.exec("BEGIN IMMEDIATE");
      other.exec("ROLLBACK");
    };

    yield* sql.withTransaction(
      Effect.andThen(
        sql`SELECT name FROM items`,
        Effect.sync(otherWriterStartsBesideDeferredBegin),
      ),
    );

    yield* sql.withTransaction(sql`INSERT INTO items (name) VALUES (${"second"})`);

    const [count] = yield* sql<{ count: number }>`SELECT count(*) AS count FROM items`;
    assert.equal(count?.count, 2);
  }).pipe(Effect.scoped, Effect.provide(SqliteClient.layer(filename)));

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-sqlite-driver-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write(`SQLite ${bundledVersion} via better-sqlite3 with plain BEGIN.\n`);
