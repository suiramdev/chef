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

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const version = db.pragma("user_version", { simple: true });
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('agent_changes', 'rule_proposals') ORDER BY name",
    )
    .pluck()
    .all();

  db.close();

  return { version, tables };
}

const exercise = (filename: string) =>
  attempt(async () => {
    const fresh = await openDatabase(filename);

    await new Bots(fresh).seed(starterAgents());
    const dev = (await fresh.snapshot()).bots.find((bot) => bot.name === "Dev");

    await fresh.close();
    assert.ok(dev, "Dev is a starter agent");
    const current = { version: schemaVersion, tables: ["agent_changes", "rule_proposals"] };

    assert.deepEqual(inspect(filename), current);

    const version25 = new Sqlite(filename);

    restoreVersion31(version25);

    version25.exec(
      `DROP TABLE agent_changes; DROP TABLE rule_proposals; PRAGMA user_version = 25;`,
    );

    version25.close();

    const reopened = await openDatabase(filename);
    const undone = await reopened.undoneAgentChanges(dev.id);
    const declined = await reopened.declinedRules(dev.id);
    const instructions = (await reopened.bot(dev.id))?.instructions;

    await reopened.close();

    assert.deepEqual(inspect(filename), current);
    assert.deepEqual(declined, [], "an agent starts with no declined rule");
    assert.deepEqual(undone, [], "an agent starts with no undone change");
    assert.equal(
      instructions,
      dev.instructions,
      "the instructions the user wrote stay as they are",
    );
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-agent-learning-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("agent learning migration: ok");
