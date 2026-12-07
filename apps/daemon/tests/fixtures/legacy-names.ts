import type Sqlite from "better-sqlite3";
import { Schema } from "effect";

const Names = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ name: Schema.String })));

const Indexes = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ name: Schema.String, sql: Schema.String })),
);

function rename(db: Sqlite.Database, from: string, to: string): void {
  const tables = () =>
    Names(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all(),
    ).map(({ name }) => name);

  for (const table of tables())
    if (table.includes(from))
      db.exec(`ALTER TABLE "${table}" RENAME TO "${table.replaceAll(from, to)}"`);

  for (const table of tables())
    for (const { name } of Names(db.prepare("SELECT name FROM pragma_table_info(?)").all(table)))
      if (name.includes(from))
        db.exec(`ALTER TABLE "${table}" RENAME COLUMN "${name}" TO "${name.replaceAll(from, to)}"`);

  for (const index of Indexes(
    db
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL AND name LIKE ?",
      )
      .all(`%${from}%`),
  )) {
    db.exec(`DROP INDEX "${index.name}"`);
    db.exec(index.sql.replace(index.name, index.name.replaceAll(from, to)));
  }
}

export function rewindToLegacyNames(db: Sqlite.Database): void {
  db.exec(`PRAGMA foreign_keys = OFF;
    ALTER TABLE threads DROP COLUMN last_activity_at;
    ALTER TABLE threads DROP COLUMN last_read_at;`);

  db.exec(`DROP INDEX agent_conversations_one_editor;
    ALTER TABLE agent_conversations RENAME TO mission_tasks;`);

  rename(db, "thread", "conversation");
  rename(db, "mission", "thread");
}
