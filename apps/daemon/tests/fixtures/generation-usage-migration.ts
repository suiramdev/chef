import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import type { RunUsage } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { spending } from "../../src/insights/spending";
import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion12 } from "./claude-era-database";

function report(costUsd: number, outputTokens: number): RunUsage {
  return {
    complete: true,
    costUsd,
    durationMs: 1_000,
    apiDurationMs: null,
    models: [
      {
        model: "claude-haiku-4-5",
        costUsd,
        inputTokens: 100,
        outputTokens,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
  };
}

const legacyRows = [
  { id: "legacy-1", createdAt: "2026-09-01T09:00:00.000Z", report: report(0.02, 10) },
  { id: "legacy-2", createdAt: "2026-09-02T09:00:00.000Z", report: report(0.03, 20) },
];

function rewindToVersion4(filename: string) {
  const db = new Sqlite(filename);

  restoreVersion12(db);
  db.exec(`DROP TABLE generation_usage;
    CREATE TABLE rephrase_usage (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, report TEXT NOT NULL);
    PRAGMA user_version = 4;`);

  const insert = db.prepare("INSERT INTO rephrase_usage (id, created_at, report) VALUES (?, ?, ?)");

  for (const row of legacyRows) insert.run(row.id, row.createdAt, JSON.stringify(row.report));
  insert.run("unreadable", "2026-09-03T09:00:00.000Z", "{");
  db.close();
}

function inspect(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%_usage'")
    .pluck()
    .all();

  const rows = db.prepare("SELECT id, kind FROM generation_usage ORDER BY created_at").all();
  const version = db.pragma("user_version", { simple: true });
  db.close();

  return { tables, rows, version };
}

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();
    rewindToVersion4(filename);

    const before = spending(
      {
        missionUsage: [],
        standalone: legacyRows.map(({ createdAt, report: usage }) => ({
          kind: "rephrase" as const,
          createdAt,
          report: usage,
        })),
      },
      new Map(),
    );

    const migrated = await openDatabase(filename);
    const usage = await migrated.generationUsage();
    const after = spending(usage, new Map());

    assert.deepEqual(
      usage.standalone,
      legacyRows.map(({ createdAt, report: usage }) => ({
        kind: "rephrase",
        createdAt,
        report: usage,
      })),
    );

    assert.deepEqual(after, before);
    assert.equal(after.costUsd, 0.05);

    await migrated.recordGenerationUsage("draft", report(0.5, 5));
    await migrated.close();

    const reopened = await openDatabase(filename);
    const kinds = (await reopened.generationUsage()).standalone.map(({ kind }) => kind);
    await reopened.close();

    assert.deepEqual(kinds, ["rephrase", "rephrase", "draft"]);

    const stored = inspect(filename);

    assert.deepEqual(stored.tables, ["generation_usage"]);
    assert.equal(stored.version, schemaVersion);
    assert.deepEqual(stored.rows.slice(0, 3), [
      { id: "legacy-1", kind: "rephrase" },
      { id: "legacy-2", kind: "rephrase" },
      { id: "unreadable", kind: "rephrase" },
    ]);

    assert.equal(stored.rows.length, 4);
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-generation-usage-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write(
  "Version 4 rephrase usage migrated to generation_usage with unchanged totals.\n",
);
