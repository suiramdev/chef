import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import type { AgentAccount } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/errors";
import { sealSecret } from "../../src/secrets";

const Text = Schema.decodeUnknownSync(Schema.String);

const key = randomBytes(32);
const sealed = (value: string) => sealSecret(key, value, "storage");

const gemini = {
  command: "gemini",
  args: ["--experimental-acp"],
  env: { GEMINI_API_KEY: sealed("s3cret") },
};

const goose = { command: "/opt/goose/bin/goose", args: ["acp"], env: {} };

const customAccount = (name: string): AgentAccount => ({
  id: randomUUID(),
  harnessId: "custom-acp",
  name,
  enabled: true,
  configDirectory: null,
});

function rewindToVersion6(filename: string) {
  const db = new Sqlite(filename);

  db.exec(`DROP INDEX agent_accounts_default;
    CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id) WHERE config_directory IS NULL;
    PRAGMA user_version = 6;`);

  db.close();
}

function indexSql(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const shape = {
    version: db.pragma("user_version", { simple: true }),
    index: Text(
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'agent_accounts_default'",
        )
        .pluck()
        .get(),
    ),
  };

  db.close();

  return shape;
}

const storesCustomAgents = (database: Database) =>
  attempt(async () => {
    const first = customAccount("Gemini");
    const second = customAccount("Goose");

    assert.equal(await database.createAgentAccount(first, gemini), true);
    assert.equal(await database.createAgentAccount(second, goose), true);
    assert.equal(
      await database.createAgentAccount(customAccount("Gemini"), goose),
      false,
      "custom agent names are unique",
    );

    await assert.rejects(
      database.createAgentAccount(customAccount("No definition")),
      /launch definition/,
    );

    await assert.rejects(
      database.createAgentAccount(customAccount("Bad key"), {
        ...goose,
        env: { "1BAD": sealed("x") },
      }),
      /launch definition/,
    );

    await assert.rejects(
      database.createAgentAccount(customAccount("Clear value"), {
        ...goose,
        env: { API_KEY: "s3cret" },
      }),
      /launch definition/,
      "env values are stored sealed only",
    );

    await assert.rejects(
      database.createAgentAccount({ ...customAccount("Elsewhere"), harnessId: "omp" }, goose),
      /Only additional Claude accounts/,
    );

    const omp = { ...customAccount("OMP"), harnessId: "omp" } as const;
    assert.equal(await database.createAgentAccount(omp), true);
    assert.equal(
      await database.createAgentAccount({ ...omp, id: randomUUID(), name: "OMP 2" }),
      false,
      "other engines keep one native account",
    );

    assert.deepEqual(Object.fromEntries(await database.customAcpAgents()), {
      [first.id]: gemini,
      [second.id]: goose,
    });

    const updated = {
      ...gemini,
      args: ["--acp"],
      env: { ...gemini.env, GEMINI_MODEL: sealed("pro") },
    };

    assert.equal(await database.updateCustomAcpAgent(first.id, "  Gemini CLI ", updated), true);
    assert.equal(await database.updateCustomAcpAgent(second.id, "Gemini CLI", goose), false);
    assert.equal(await database.updateCustomAcpAgent(omp.id, "OMP", goose), false);
    assert.deepEqual((await database.customAcpAgents()).get(first.id), updated);
    assert.equal(
      (await database.snapshot()).agentAccounts.find((account) => account.id === first.id)?.name,
      "Gemini CLI",
    );

    assert.deepEqual(Object.fromEntries(await database.plaintextCustomAcpAgents()), {});

    assert.equal(await database.removeAgentAccount(second.id), true);
    assert.equal(await database.removeAgentAccount(omp.id), false, "native accounts stay");
    assert.deepEqual([...(await database.customAcpAgents()).keys()], [first.id]);
  });

const run = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();
    const fresh = indexSql(filename);

    assert.equal(fresh.version, 8);
    assert.match(fresh.index, /harness_id <> 'custom-acp'/);

    if (process.argv[2] === "migrated") {
      rewindToVersion6(filename);
      assert.doesNotMatch(indexSql(filename).index, /custom-acp/);
    }

    const database = await openDatabase(filename);

    await runPromise(
      storesCustomAgents(database).pipe(Effect.ensuring(Effect.promise(() => database.close()))),
    );

    assert.deepEqual(indexSql(filename), fresh);
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-custom-acp-storage-"))),
    (directory) => run(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write(
  process.argv[2] === "migrated"
    ? "Version 6 database migrated to store several custom ACP agents.\n"
    : "Fresh database stores several custom ACP agents.\n",
);
