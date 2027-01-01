import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";
import { starterAgents } from "./starter-agents";
import { restoreVersion31 } from "./version-31";

const missionId = "8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a";

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const version = db.pragma("user_version", { simple: true });
  const columns = db.prepare("SELECT name FROM pragma_table_info('missions')").pluck().all();

  db.close();

  return { version, columns };
}

const exercise = (filename: string) =>
  attempt(async () => {
    const fresh = await openDatabase(filename);

    await new Bots(fresh).seed(starterAgents());
    const dev = (await fresh.snapshot()).bots.find((bot) => bot.name === "Dev");

    await fresh.close();
    assert.ok(dev, "Dev is a starter agent");
    assert.equal(inspect(filename).version, schemaVersion);
    assert.ok(inspect(filename).columns.includes("handoff_json"));

    const version23 = new Sqlite(filename);

    restoreVersion31(version23);

    version23.exec(`ALTER TABLE missions DROP COLUMN handoff_json; PRAGMA user_version = 23;`);
    version23
      .prepare(
        `INSERT INTO missions (id, name, mode, harness_id, approval_mode, last_activity_at, owner_bot_id)
          VALUES (?, 'Shelves', 'checkout', 'pi', 'auto', '2026-12-01T09:00:00.000Z', ?)`,
      )
      .run(missionId, dev.id);

    version23.close();

    const reopened = await openDatabase(filename);
    const mission = (await reopened.snapshot()).missions.find((item) => item.id === missionId);
    const pending = await reopened.pendingHandOff(missionId);
    const waiting = await reopened.pendingHandOffs();

    await reopened.close();

    assert.equal(inspect(filename).version, schemaVersion);
    assert.ok(inspect(filename).columns.includes("handoff_json"));
    assert.equal(mission?.ownerBotId, dev.id, "an existing mission keeps its owner");
    assert.equal(pending, null, "and owes its owner no hand-off turn");
    assert.deepEqual(waiting, []);
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-mission-hand-off-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("mission hand-off migration: ok");
