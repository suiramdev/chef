// SAFETY: test-only inline script; it gives a migrated database the table names it had before Missions and Threads so legacy migrations run again.
export const legacyNamesScript = `
{
  db.exec("PRAGMA foreign_keys=OFF; ALTER TABLE threads DROP COLUMN last_activity_at; ALTER TABLE threads DROP COLUMN last_read_at;");
  const rename = (from, to) => {
    const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((row) => row.name);
    for (const table of tables()) if (table.includes(from)) db.exec('ALTER TABLE "' + table + '" RENAME TO "' + table.replaceAll(from, to) + '"');
    for (const table of tables())
      for (const column of db.prepare("SELECT name FROM pragma_table_info(?)").all(table))
        if (column.name.includes(from)) db.exec('ALTER TABLE "' + table + '" RENAME COLUMN "' + column.name + '" TO "' + column.name.replaceAll(from, to) + '"');
    for (const index of db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL AND name LIKE ?").all("%" + from + "%")) {
      db.exec('DROP INDEX "' + index.name + '"');
      db.exec(index.sql.replace(index.name, index.name.replaceAll(from, to)));
    }
  };
  rename("thread", "conversation");
  rename("mission", "thread");
}
`;
