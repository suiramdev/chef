import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { fauxToolCall } from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/errors";
import {
  act,
  bash,
  Threads,
  createPantry,
  isolate,
  piAccounts,
  reply,
  scriptedPi,
  write,
} from "../controlled-pi";

const question = "Which shelf should hold the flour?";

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-approval-mode-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const workspace = repository.repositoryPath;
        const build = path.join(workspace, "build");
        const notes = path.join(workspace, "notes.md");
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
            const threads = new Threads(database, dataDirectory, accounts, {
              answered: new Set(["auto-question", "ask-bash", "yolo-removal"]),
            });

            await mkdir(build);
            pi.script(
              act(bash("auto-bash", "rm -rf build && git status")),
              act(write("auto-write", notes, "Pantry notes")),
              act(
                fauxToolCall(
                  "ask_user_question",
                  {
                    questions: [
                      {
                        question,
                        options: [
                          { label: "Top", description: "The top shelf" },
                          { label: "Bottom", description: "The bottom shelf" },
                        ],
                        multiSelect: false,
                      },
                    ],
                  },
                  { id: "auto-question" },
                ),
              ),
              reply("The flour goes on the top shelf."),
            );

            const auto = await threads.start(projectId, agentAccountId, "auto", "Tidy up.");

            assert.equal(auto.approvalMode, "auto");

            const asked = await threads.approval("auto-question");

            assert.deepEqual(
              asked.questions?.map((item) => item.question),
              [question],
            );

            await threads.manager.respond(auto.id, asked.approvalId, "allow", {
              [question]: "Top",
            });

            await threads.completed(auto);
            assert.deepEqual(threads.requestedCallIds(auto.id), ["auto-question"]);
            await assert.rejects(access(build), { code: "ENOENT" });
            assert.equal(await readFile(notes, "utf8"), "Pantry notes");
            assert.equal(
              (await database.snapshot()).missions.find((mission) => mission.id === auto.id)
                ?.approvalMode,
              "auto",
            );

            await mkdir(build);
            pi.script(act(bash("ask-bash", "rm -rf build && git status")), reply("Cleaned."));

            const ask = await threads.start(projectId, agentAccountId, "ask", "Clean up.");
            const bashApproval = await threads.approval("ask-bash");

            assert.ok(
              threads.events.some(
                (event) =>
                  event.type === "run-status" &&
                  event.runId === bashApproval.runId &&
                  event.status === "awaiting-approval",
              ),
            );

            await access(build);
            await threads.manager.respond(ask.id, bashApproval.approvalId, "allow");

            await threads.completed(ask);
            assert.deepEqual(threads.requestedCallIds(ask.id), ["ask-bash"]);
            await assert.rejects(access(build), { code: "ENOENT" });

            // SAFETY: the critical removal names a path that does not exist, so nothing is lost even if a regression let it run.
            const npmrc = path.join(workspace, ".npmrc");
            const removal = "rm -rf /chef-yolo-fixture-missing";

            await access(notes);
            pi.script(
              act(bash("yolo-reset", "git add -A && git reset --hard")),
              act(write("yolo-write", npmrc, "save-exact=true")),
              act(bash("yolo-removal", removal)),
              reply("Reset."),
            );

            const yolo = await threads.start(projectId, agentAccountId, "yolo", "Reset it all.");

            assert.equal(yolo.approvalMode, "yolo");

            const critical = await threads.approval("yolo-removal");

            assert.equal(critical.reason, "Removes a critical path: /chef-yolo-fixture-missing.");
            assert.equal(critical.alwaysAllow, undefined);
            await threads.manager.respond(yolo.id, critical.approvalId, "deny");

            await threads.completed(yolo);
            assert.deepEqual(threads.requestedCallIds(yolo.id), ["yolo-removal"]);
            await assert.rejects(access(notes), { code: "ENOENT" });
            assert.equal(await readFile(npmrc, "utf8"), "save-exact=true");

            const stored = (await database.snapshot()).missions;

            assert.deepEqual(
              [auto, ask, yolo].map(
                ({ id }) => stored.find((mission) => mission.id === id)?.approvalMode,
              ),
              ["auto", "ask", "yolo"],
            );

            assert.equal(pi.unanswered(), 0);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Auto mode ran Pi's bash and write without approval; ask mode and questions still asked; YOLO ran a hard reset and a sensitive edit and only asked before a critical removal.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
