import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { ThreadError } from "../../src/threads/errors";
import {
  createPantry,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
  Threads,
} from "../controlled-agent";
import { getSystemMessageText, type ModelStep } from "../fake-agent/model";
import { restoreVersion31 } from "./version-31";

const TableSql = Schema.decodeUnknownSync(Schema.Struct({ sql: Schema.String }));

const Columns = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ name: Schema.String, notnull: Schema.Number })),
);

// SAFETY: rebuilds missions with the NOT NULL project_id every database had before version 18, so reopening exercises the real migration.
function rewindToVersion17(filename: string) {
  const db = new Sqlite(filename);
  const { sql } = TableSql(
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'missions'").get(),
  );

  const strict = sql
    .replace(
      "project_id TEXT REFERENCES projects(id)",
      "project_id TEXT NOT NULL REFERENCES projects(id)",
    )
    .replace(/^CREATE TABLE (IF NOT EXISTS )?("?)missions\2/, "CREATE TABLE missions_old");

  assert.notEqual(strict, sql, "Version 18 stores a nullable project_id.");
  restoreVersion31(db);
  db.exec(`PRAGMA foreign_keys = OFF;
    ${strict};
    INSERT INTO missions_old SELECT * FROM missions;
    DROP TABLE missions;
    ALTER TABLE missions_old RENAME TO missions;
    PRAGMA user_version = 17;`);

  db.close();
}

function projectIdNullable(filename: string) {
  const db = new Sqlite(filename, { readonly: true });
  const column = Columns(db.prepare("PRAGMA table_info(missions)").all()).find(
    (item) => item.name === "project_id",
  );

  db.close();

  return column?.notnull === 0;
}

interface Seen {
  readonly system: string;
  readonly prompt: string;
}

const observed: (seen: Seen[]) => ModelStep = (seen) => (context) => {
  seen.push({
    system: context.messages
      .flatMap((message) => (message.role === "system" ? [getSystemMessageText(message)] : []))
      .join("\n\n"),
    prompt: said(context.messages.findLast((message) => message.role === "user")),
  });

  return reply("Here is a recipe.");
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () =>
      realpath(await mkdtemp(path.join(tmpdir(), "chef-missions-without-project-"))),
    ),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const filename = path.join(directory, "chef.sqlite");
        await mkdir(dataDirectory, { mode: 0o700 });

        let projectMissionId = "";

        {
          const database = await openDatabase(filename);
          const agent = scriptedAgent();
          const { accounts, agentAccountId } = await agentAccounts(database, dataDirectory, agent);
          const threads = new Threads(database, dataDirectory, accounts);
          const projectId = await database.createProject("Pantry", [repository]);

          agent.script(reply("Stocked."));
          const mission = await threads.start(projectId, agentAccountId, "auto", "Stock up.");
          await threads.completed(mission);
          projectMissionId = mission.id;
          await threads.manager.close();
          await database.close();
        }

        rewindToVersion17(filename);
        assert.equal(projectIdNullable(filename), false);

        const database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            assert.equal(projectIdNullable(filename), true);

            const before = (await database.snapshot()).missions.find(
              (item) => item.id === projectMissionId,
            );

            assert.ok(before?.projectId, "Missions in a Project keep it across the migration.");
            assert.equal(before.workspaces.length, 1);

            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const threads = new Threads(database, dataDirectory, accounts);
            const seen: Seen[] = [];

            await assert.rejects(
              threads.manager.start({
                type: "start-mission",
                projectId: null,
                agentAccountId,
                model: fakeModel,
                effort: null,
                approvalMode: "auto",
                mode: "worktree",
                prompt: "Look at Pantry.",
                context: {
                  mentions: [
                    {
                      start: 8,
                      end: 14,
                      target: {
                        type: "repository",
                        repositoryId: before.workspaces[0]!.repositoryId,
                      },
                    },
                  ],
                  attachmentIds: [],
                },
              }),
              (cause: unknown) => cause instanceof ThreadError && cause.field === "context",
            );

            agent.script(observed(seen), observed(seen));
            const unassigned = await threads.start(null, agentAccountId, "auto", "Suggest a soup.");

            assert.equal(unassigned.projectId, null);
            await threads.completed(unassigned);

            const after = threads.events.length;

            await threads.manager.send({
              type: "send-message",
              missionId: unassigned.id,
              prompt: "Make it vegetarian.",
              model: fakeModel,
              effort: null,
              approvalMode: "auto",
              context: { mentions: [], attachmentIds: [] },
            });

            const followUp = await threads.ended(unassigned.id, after);

            assert.equal(followUp.status, "completed", followUp.message ?? undefined);
            assert.equal(seen.length, 2);

            for (const { system, prompt } of seen) {
              assert.equal(
                system.split("isn't attached to any Project, so it has no Repositories").length,
                2,
                "the model is told once that the Mission has no Repositories",
              );

              assert.doesNotMatch(`${system}\n${prompt}`, new RegExp(repository.repositoryPath));
            }

            assert.match(seen[1]!.prompt, /^User prompt:\nMake it vegetarian\.\n/);

            const stored = (await database.snapshot()).missions.find(
              (item) => item.id === unassigned.id,
            );

            assert.equal(stored?.projectId, null);
            assert.deepEqual(stored?.workspaces, []);
            assert.equal(stored?.name, "Pantry run");

            const projectId = before.projectId;
            const deleted = await database.deleteProject(projectId);

            assert.equal(deleted.status, "deleted");
            assert.deepEqual(
              (await database.snapshot()).missions.map((item) => item.id),
              [unassigned.id],
              "Deleting a Project leaves Missions outside it.",
            );

            assert.equal(agent.unanswered(), 0);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Version 18 made project_id nullable and kept Project Missions; a Mission outside any Project started, took a follow-up without Repository context and outlived a deleted Project.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
