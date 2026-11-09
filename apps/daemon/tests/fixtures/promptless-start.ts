import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase } from "@chef/database";
import { emptyMissionLayout, defaultMissionName } from "@chef/domain";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/errors";
import { createPantry, isolate, piAccounts, scriptedPi, Threads } from "../controlled-pi";

const execute = promisify(execFile);
const temporary = tmpdir();

function scenario(mode: "worktree" | "checkout") {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(async () =>
        realpath(await mkdtemp(path.join(temporary, `chef-promptless-${mode}-`))),
      ),
      (directory) =>
        attempt(async () => {
          await isolate(directory);
          const first = await createPantry(directory);
          await mkdir(path.join(directory, "second"));
          const second = await createPantry(path.join(directory, "second"));
          const dataDirectory = path.join(directory, "data");
          await mkdir(dataDirectory, { mode: 0o700 });
          const database = await openDatabase(path.join(directory, "chef.sqlite"));

          await runPromise(
            attempt(async () => {
              const projectId = await database.createProject("Pantry", [first, second]);
              const repositories = (await database.snapshot()).projects.find(
                (item) => item.id === projectId,
              )!.repositories;

              const { accounts, agentAccountId } = await piAccounts(
                database,
                dataDirectory,
                scriptedPi(),
              );

              const threads = new Threads(database, dataDirectory, accounts);

              const mission = await threads.manager.start({
                type: "start-mission",
                projectId,
                agentAccountId,
                model: "faux/m1",
                effort: null,
                approvalMode: "ask",
                mode,
                prompt: "  ",
                context: { mentions: [], attachmentIds: [] },
                branch: mode === "worktree" ? "feature/pantry-shelves" : undefined,
              });

              const stored = (await database.snapshot()).missions.find(
                (item) => item.id === mission.id,
              );

              assert.ok(stored, "The Mission is saved before start resolves.");
              assert.deepEqual(stored.layout, emptyMissionLayout);
              assert.equal(stored.name, defaultMissionName);
              assert.equal(stored.approvalMode, "ask");
              assert.equal(stored.workspaces.length, 2);
              assert.deepEqual(threads.events, []);
              assert.deepEqual(threads.failures, []);
              assert.deepEqual((await database.threadReplay(mission.id, 0)).events, []);

              for (const workspace of stored.workspaces) {
                const repository = repositories.find((item) => item.id === workspace.repositoryId)!;

                if (mode === "worktree") {
                  assert.match(workspace.branch ?? "", /^feature\/pantry-shelves$/);
                  assert.notEqual(workspace.workspacePath, repository.repositoryPath);
                  const { stdout } = await execute("git", [
                    "-C",
                    workspace.workspacePath,
                    "branch",
                    "--show-current",
                  ]);

                  assert.equal(stdout.trim(), workspace.branch);
                } else assert.equal(workspace.workspacePath, repository.repositoryPath);
              }
            }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
          );
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}

await runPromise(
  attempt(async () => {
    await scenario("worktree");
    await scenario("checkout");
    process.stdout.write("A start without a prompt prepared workspaces without a run.\n");
  }).pipe(Effect.orDie),
);
