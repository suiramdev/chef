import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion12 } from "./claude-era-database";

const projectId = randomUUID();

const developer = {
  name: "Dev",
  title: "Software Developer",
  description: "Builds features and fixes bugs across the codebase.",
  instructions:
    "You are a software developer. Read the surrounding code before changing it, keep changes small and focused, match the existing style, and verify your work with the project's own checks before reporting back.",
  image: null,
  avatar: null,
  harnessId: "chef",
  model: null,
  effort: null,
  approvalMode: "ask",
  skills: { type: "all" },
  mcpServers: [],
  availability: { type: "everywhere" },
} as const;

const Names = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ name: Schema.String })));

function rewindToVersion7(filename: string) {
  const db = new Sqlite(filename);

  restoreVersion12(db);
  db.exec(`DROP TABLE brigade_settings;
    DROP TABLE bots;
    PRAGMA user_version = 7;`);

  db.prepare("INSERT INTO projects (id, name) VALUES (?, ?)").run(projectId, "Existing project");
  db.close();
}

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const shape = {
    version: db.pragma("user_version", { simple: true }),
    tables: Names(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('bots', 'brigade_settings') ORDER BY name",
        )
        .all(),
    ).map(({ name }) => name),
    foreignKeyViolations: db.pragma("foreign_key_check"),
  };

  db.close();

  return shape;
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-bots-migration-"))),
    (directory) =>
      attempt(async () => {
        const filename = path.join(directory, "chef.sqlite");
        await (await openDatabase(filename)).close();
        assert.deepEqual(inspect(filename).tables, ["bots", "brigade_settings"]);

        rewindToVersion7(filename);
        assert.deepEqual(inspect(filename), {
          version: 7,
          tables: [],
          foreignKeyViolations: [],
        });

        const database = await openDatabase(filename);
        assert.deepEqual(inspect(filename), {
          version: schemaVersion,
          tables: ["bots", "brigade_settings"],
          foreignKeyViolations: [],
        });

        const before = await database.snapshot();
        assert.deepEqual(
          before.projects.map((project) => project.id),
          [projectId],
          "existing projects survive the migration",
        );

        assert.deepEqual(before.bots, []);
        assert.equal(before.defaultBotId, null);

        assert.deepEqual(
          before.agentAccounts.map(({ harnessId }) => harnessId),
          ["chef"],
          "the migrated database runs only on its Pi account",
        );

        const pi = before.agentAccounts[0]!;

        const bot = await database.createBot({
          ...developer,
          id: randomUUID(),
          agentAccountId: pi.id,
          createdAt: new Date().toISOString(),
          archivedAt: null,
        });

        assert.ok(await database.setDefaultBotId(bot.id));
        await database.close();

        const reopened = await openDatabase(filename);
        const after = await reopened.snapshot();
        await reopened.close();

        assert.deepEqual(after.bots, [bot], "bots survive reopening a migrated database");
        assert.equal(after.defaultBotId, bot.id);
        assert.equal(inspect(filename).version, schemaVersion);

        const legacy = new Sqlite(filename);
        legacy
          .prepare("UPDATE bots SET avatar = 'retired-avatar', skills_json = ? WHERE id = ?")
          .run(JSON.stringify(["release-notes"]), bot.id);

        legacy.close();

        const upgraded = await openDatabase(filename);
        const [stored] = (await upgraded.snapshot()).bots;
        await upgraded.close();

        assert.equal(stored?.avatar, null, "an avatar dropped from the set falls back to none");

        const older = new Sqlite(filename);
        older.prepare("UPDATE bots SET avatar = 'crown' WHERE id = ?").run(bot.id);
        older.close();

        const redrawn = await openDatabase(filename);
        const [worn] = (await redrawn.snapshot()).bots;
        await redrawn.close();

        assert.equal(worn?.avatar, "fox", "an avatar from the first set becomes its beast");
        assert.deepEqual(
          stored?.skills,
          { type: "selected", names: ["release-notes"] },
          "a legacy skill list keeps the names it listed",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write("Version 7 database migrated to Brigade bots.\n");
