import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { Effect } from "effect";

import { ConversationError } from "../../src/conversations";
import { attempt, runPromise } from "../../src/errors";
import {
  act,
  bash,
  Conversations,
  createPantry,
  edit,
  isolate,
  piAccounts,
  reply,
  scriptedPi,
  write,
} from "../controlled-pi";

const answered: ReadonlySet<string> = new Set([
  "log-remembered",
  "log-piped",
  "log-chained",
  "log-outside",
  "status",
  "edit-remembered",
  "edit-hook",
  "edit-outside",
  "diff-first",
  "status-again",
]);

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-approval-rules-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const workspace = repository.repositoryPath;
        const stock = path.join(workspace, "src", "stock.ts");
        const filename = path.join(directory, "chef.sqlite");
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        await mkdir(path.dirname(stock));
        await writeFile(stock, "export const stock = 'flour';\n");

        const pi = scriptedPi();
        let database = await openDatabase(filename);
        const projectId = await database.createProject("Pantry", [repository]);

        await runPromise(
          attempt(async () => {
            let { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
            let conversations = new Conversations(database, dataDirectory, accounts, { answered });

            pi.script(
              act(bash("log-remembered", "git log --oneline")),
              act(bash("log-variant", "git log -n 1 --format=%H")),
              act(bash("log-piped", "git log --oneline | cat")),
              act(bash("log-chained", "git log && rm -rf src")),
              act(bash("log-outside", `git log --output=${path.join(directory, "chef-log")}`)),
              act(bash("status", "git status")),
              act(edit("edit-remembered", stock, "'flour'", "'sugar'")),
              act(write("write-covered", path.join(workspace, "notes.md"), "Pantry notes")),
              act(edit("edit-hook", path.join(workspace, ".git", "hooks", "pre-commit"), "a", "b")),
              act(write("edit-outside", path.join(directory, "elsewhere.txt"), "Outside")),
              reply("Done."),
            );

            const first = await conversations.start(projectId, agentAccountId, "ask", "Tidy.");
            const log = await conversations.approval("log-remembered");

            assert.deepEqual(log.alwaysAllow, { label: "`git log` commands in pantry" });

            await assert.rejects(
              conversations.manager.respond(first.id, log.approvalId, "deny", undefined, "always"),
              (error) =>
                error instanceof ConversationError &&
                error.message === "Only an allowed request can be remembered.",
            );

            await conversations.manager.respond(
              first.id,
              log.approvalId,
              "allow",
              undefined,
              "always",
            );

            for (const [callId, decision] of [
              ["log-piped", "allow"],
              ["log-chained", "deny"],
              ["log-outside", "deny"],
            ] as const) {
              const unsafe = await conversations.approval(callId);

              assert.equal(unsafe.alwaysAllow, undefined, callId);
              await assert.rejects(
                conversations.manager.respond(
                  first.id,
                  unsafe.approvalId,
                  "allow",
                  undefined,
                  "always",
                ),
                (error) =>
                  error instanceof ConversationError &&
                  error.message === "Chef can't remember this request. Allow it once instead.",
              );

              await conversations.manager.respond(first.id, unsafe.approvalId, decision);
            }

            const status = await conversations.approval("status");

            assert.deepEqual(status.alwaysAllow, { label: "`git status` commands in pantry" });
            await conversations.manager.respond(first.id, status.approvalId, "allow");

            const edited = await conversations.approval("edit-remembered");

            assert.deepEqual(edited.alwaysAllow, { label: "File edits in pantry" });
            await conversations.manager.respond(
              first.id,
              edited.approvalId,
              "allow",
              undefined,
              "always",
            );

            for (const callId of ["edit-hook", "edit-outside"]) {
              const unsafe = await conversations.approval(callId);

              assert.equal(unsafe.alwaysAllow, undefined, callId);
              await conversations.manager.respond(first.id, unsafe.approvalId, "deny");
            }

            await conversations.completed(first);
            assert.deepEqual(conversations.requestedCallIds(first.id), [
              "log-remembered",
              "log-piped",
              "log-chained",
              "log-outside",
              "status",
              "edit-remembered",
              "edit-hook",
              "edit-outside",
            ]);

            await access(path.join(workspace, "src"));
            assert.equal(await readFile(stock, "utf8"), "export const stock = 'sugar';\n");
            assert.equal(await readFile(path.join(workspace, "notes.md"), "utf8"), "Pantry notes");
            await assert.rejects(access(path.join(directory, "chef-log")), { code: "ENOENT" });
            await assert.rejects(access(path.join(directory, "elsewhere.txt")), {
              code: "ENOENT",
            });

            pi.script(
              act(bash("diff-first", "git diff"), bash("diff-second", "git diff --stat")),
              reply("No changes staged."),
            );

            const second = await conversations.start(projectId, agentAccountId, "ask", "Diff.");
            const diff = await conversations.approval("diff-first");

            assert.deepEqual(diff.alwaysAllow, { label: "`git diff` commands in pantry" });
            await conversations.manager.respond(
              second.id,
              diff.approvalId,
              "allow",
              undefined,
              "always",
            );

            await conversations.completed(second);
            assert.deepEqual(conversations.requestedCallIds(second.id), ["diff-first"]);

            await database.close();
            database = await openDatabase(filename);
            ({ accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi));
            conversations = new Conversations(database, dataDirectory, accounts, { answered });

            pi.script(
              act(bash("log-after-restart", "git log --oneline -n 3")),
              act(bash("status-again", "git status")),
              act(
                write("write-after-restart", path.join(workspace, "src", "shelf.ts"), "export {};"),
              ),
              act(bash("diff-after-restart", "git diff --cached")),
              reply("Done again."),
            );

            const third = await conversations.start(projectId, agentAccountId, "ask", "Again.");
            const again = await conversations.approval("status-again");

            assert.deepEqual(again.alwaysAllow, { label: "`git status` commands in pantry" });
            await conversations.manager.respond(third.id, again.approvalId, "allow");

            await conversations.completed(third);
            assert.deepEqual(conversations.requestedCallIds(third.id), ["status-again"]);
            assert.equal(
              await readFile(path.join(workspace, "src", "shelf.ts"), "utf8"),
              "export {};",
            );

            assert.equal(pi.unanswered(), 0);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write("Remembered approvals persisted across runs, threads and restart.\n");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
