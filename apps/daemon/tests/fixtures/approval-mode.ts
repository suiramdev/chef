import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  Threads,
  createPantry,
  isolate,
  agentAccounts,
  reply,
  scriptedAgent,
  write,
} from "../controlled-agent";
import { toolCall } from "../fake-agent/model";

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
            const agent = scriptedAgent();
            const { accounts, agentAccountId } = await agentAccounts(
              database,
              dataDirectory,
              agent,
            );

            const threads = new Threads(database, dataDirectory, accounts, {
              answered: new Set(["auto-question", "ask-bash", "after-ask", "stored-auto"]),
            });

            await mkdir(build);
            agent.script(
              act(bash("auto-bash", "rm -rf build && git status")),
              act(write("auto-write", notes, "Pantry notes")),
              act(
                toolCall(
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
            agent.script(act(bash("ask-bash", "rm -rf build && git status")), reply("Cleaned."));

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

            // SAFETY: each YOLO action is one auto would guard, chosen so it stays inside the temp pantry: the force push has no remote to reach.
            const npmrc = path.join(workspace, ".npmrc");

            await database.setThreadSettings({ approvalMode: "yolo" });
            await access(notes);
            agent.script(
              act(bash("yolo-reset", "git add -A && git reset --hard")),
              act(write("yolo-write", npmrc, "save-exact=true")),
              act(bash("yolo-push", "git push --force origin main || true")),
              reply("Reset."),
            );

            const yolo = await threads.start(projectId, agentAccountId, "yolo", "Reset it all.");

            assert.equal(yolo.approvalMode, "yolo");
            await threads.completed(yolo);
            assert.deepEqual(threads.requestedCallIds(yolo.id), []);
            await assert.rejects(access(notes), { code: "ENOENT" });
            assert.equal(await readFile(npmrc, "utf8"), "save-exact=true");

            const stored = (await database.snapshot()).missions;

            assert.deepEqual(
              [auto, ask, yolo].map(
                ({ id }) => stored.find((mission) => mission.id === id)?.approvalMode,
              ),
              ["auto", "ask", "yolo"],
            );

            await database.setThreadSettings({ approvalMode: "auto" });
            agent.script(
              act(bash("before-ask", "echo before")),
              async () => {
                await database.setThreadSettings({ approvalMode: "ask" });

                return act(bash("after-ask", "echo after"));
              },
              reply("Tightened."),
            );

            const running = await threads.start(projectId, agentAccountId, "auto", "Keep going.");
            const tightened = await threads.approval("after-ask");

            await threads.manager.respond(running.id, tightened.approvalId, "deny");
            await threads.completed(running);
            assert.deepEqual(
              threads.requestedCallIds(running.id),
              ["after-ask"],
              "choosing Ask holds back a turn that started in auto",
            );

            agent.script(act(bash("stored-auto", "echo woken")), reply("Woken."));

            const stale = await threads.start(projectId, agentAccountId, "auto", "Wake up.");
            const woken = await threads.approval("stored-auto");

            await threads.manager.respond(stale.id, woken.approvalId, "deny");
            await threads.completed(stale);
            assert.deepEqual(
              threads.requestedCallIds(stale.id),
              ["stored-auto"],
              "a turn started with a mission's stored auto mode still asks under Ask",
            );

            assert.equal(agent.unanswered(), 0);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Auto mode ran Chef's bash and write without approval; ask mode and questions still asked; YOLO ran a hard reset, a sensitive edit and a force push without asking.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
