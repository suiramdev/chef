import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { NewerDatabaseError, openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";

function shape(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const result = {
    version: db.pragma("user_version", { simple: true }),
    tables: db.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all(),
  };

  db.close();

  return result;
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-newer-database-"))),
    (directory) =>
      attempt(async () => {
        const filename = path.join(directory, "chef.sqlite");
        await (await openDatabase(filename)).close();
        assert.equal(shape(filename).version, schemaVersion);

        const newer = new Sqlite(filename);
        newer.pragma(`user_version = ${schemaVersion + 1}`);
        newer.close();

        const before = shape(filename);

        const refused = await openDatabase(filename).then(
          () => undefined,
          (error: Error) => error,
        );

        assert.ok(refused instanceof NewerDatabaseError, String(refused));
        assert.equal(refused.version, schemaVersion + 1);
        assert.match(refused.message, /newer version of Chef/);
        assert.match(refused.message, /Update Chef/);

        assert.deepEqual(shape(filename), before, "the newer database is left untouched");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("An older Chef refuses a newer database and leaves it untouched.");
