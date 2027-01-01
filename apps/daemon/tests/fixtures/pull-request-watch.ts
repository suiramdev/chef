import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import {
  pullRequestWakeUpLimit,
  type PullRequest,
  type PullRequestWakeUp,
  type ThreadEvent,
} from "@chef/domain";
import { Effect } from "effect";

import type { ReviewNote } from "../../src/forge/github/watch";
import type { WorkspaceWatch } from "../../src/forge/pull-requests";
import { PullRequestWatcher } from "../../src/missions/pull-request-watcher";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  createPantry,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
  terminal,
  Threads,
  type RunStatus,
} from "../controlled-agent";
import { toolCall, type ModelStep } from "../fake-agent/model";

type MessageStart = Extract<ThreadEvent, { type: "message-start" }>;

const pullRequest = (fields: Partial<PullRequest> = {}): PullRequest => ({
  number: 7,
  title: "Stock the pantry",
  body: "",
  url: "https://github.com/octo/pantry/pull/7",
  state: "open",
  baseRepository: "octo/pantry",
  baseBranch: "main",
  headBranch: "pantry-run",
  headCommit: "c0ffee0001",
  mergeable: "mergeable",
  mergeState: "clean",
  mergeMethods: ["squash"],
  additions: 3,
  deletions: 1,
  changedFiles: 1,
  checks: [{ name: "build", state: "success", url: "https://github.com/octo/pantry/runs/1" }],
  review: null,
  ...fields,
});

const failing = (name: string) => ({
  name,
  state: "failure" as const,
  url: `https://github.com/octo/pantry/runs/${name}`,
});

const note = (fields: Partial<ReviewNote> & Pick<ReviewNote, "key" | "body">): ReviewNote => ({
  author: "coderabbitai[bot]",
  url: `https://github.com/octo/pantry/pull/7#${fields.key}`,
  path: null,
  changesRequested: false,
  createdAt: new Date().toISOString(),
  ...fields,
});

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pr-watch-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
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

            const seen: string[] = [];
            const gate = path.join(directory, "busy-gate");

            const route: ModelStep = (context) => {
              const last = said(context.messages.findLast((message) => message.role === "user"));

              seen.push(last);

              if (last.includes("fixture:busy"))
                return context.messages.at(-1)?.role === "toolResult"
                  ? reply("Back at the pass.")
                  : act(
                      toolCall("bash", {
                        command: `while [ ! -e '${gate}' ]; do sleep 0.02; done`,
                      }),
                    );

              return reply(last.includes("Chef watches pull request") ? "On it." : "Done.");
            };

            agent.script(...Array.from({ length: 200 }, () => route));

            const sous = await database.createBot({
              id: randomUUID(),
              name: "Sous",
              title: "Sous-chef",
              description: "",
              instructions: "",
              image: null,
              avatar: null,
              harnessId: "chef",
              agentAccountId,
              model: null,
              effort: null,
              approvalMode: "auto",
              skills: { type: "all" },
              mcpServers: [],
              availability: { type: "everywhere" },
              createdAt: new Date().toISOString(),
              archivedAt: null,
            });

            await database.setThreadSettings({ watchPullRequests: true });

            let forge: WorkspaceWatch = { status: "none" };
            let calls = 0;
            const watchFailures: unknown[] = [];
            let threads = new Threads(database, dataDirectory, accounts);

            const watcherFor = (on: Threads | null) =>
              new PullRequestWatcher({
                database,
                source: async () => {
                  calls += 1;

                  return forge;
                },
                wake: (missionId) => on?.manager.wakeUp(missionId),
                snapshotChanged: async () => undefined,
                reportError: (cause) => watchFailures.push(cause),
                intervalMs: 60 * 60 * 1000,
                maxIntervalMs: 8 * 60 * 60 * 1000,
              });

            let watcher = watcherFor(threads);

            const mission = await threads.manager.start({
              type: "start-mission",
              projectId,
              agentAccountId,
              model: fakeModel,
              effort: null,
              approvalMode: "auto",
              mode: "checkout",
              prompt: "Stock the pantry.",
              context: { mentions: [], attachmentIds: [] },
              ownerBotId: sous.id,
            });

            await threads.completed(mission);

            const watches = async (missionId = mission.id) =>
              (await database.snapshot()).pullRequestWatches.filter(
                (watch) => watch.missionId === missionId,
              );

            const wakeUpsIn = (on: Threads) =>
              on.events.filter(
                (event): event is MessageStart =>
                  event.type === "message-start" &&
                  event.role === "user" &&
                  event.missionId === mission.id &&
                  event.author?.type === "chef" &&
                  (event.context?.pullRequests?.length ?? 0) > 0,
              );

            const wokeUp = async (on: Threads, count: number): Promise<PullRequestWakeUp> => {
              await on.until(() => wakeUpsIn(on).length >= count);
              const message = wakeUpsIn(on)[count - 1];

              assert.ok(message, "the owner got a wake-up");

              await on.next(
                (event): event is RunStatus =>
                  event.type === "run-status" &&
                  event.runId === message.runId &&
                  terminal.has(event.status),
              );

              const wakeUp = message.context?.pullRequests?.at(-1);

              assert.ok(wakeUp, "the wake-up names its pull request");

              return wakeUp;
            };

            await watcher.check();
            assert.deepEqual(
              (await watches()).map((watch) => watch.status),
              ["waiting"],
              "a mission without a pull request waits for one",
            );

            forge = {
              status: "found",
              repository: "octo/pantry",
              pullRequest: pullRequest({ checks: [failing("test")] }),
              notes: [
                note({
                  key: "comment:old",
                  body: "An old remark from before watching.",
                  createdAt: "2001-01-01T00:00:00Z",
                }),
              ],
            };

            await watcher.check();
            const checks = await wokeUp(threads, 1);

            assert.deepEqual(checks.checks, ["test"]);
            assert.equal(checks.number, 7);
            assert.equal(checks.url, "https://github.com/octo/pantry/pull/7");
            const checksPrompt = seen.findLast((prompt) => prompt.includes("Chef watches"));

            assert.ok(checksPrompt?.includes("`test`: https://github.com/octo/pantry/runs/test"));
            assert.ok(
              checksPrompt?.includes("Message from Chef, not from the user:"),
              "the owner hears the wake-up comes from Chef",
            );

            assert.ok(
              !checksPrompt?.includes("An old remark"),
              "comments from before watching don't wake the owner",
            );

            assert.equal((await watches())[0]?.status, "watching");
            assert.equal((await watches())[0]?.lastWakeUp?.summary, "CI failed on #7: test");

            await watcher.check();
            assert.equal(wakeUpsIn(threads).length, 1, "the same failure wakes the owner once");

            forge = {
              ...forge,
              notes: [
                ...forge.notes,
                note({
                  key: "review:R1",
                  body: "Rename the jar before merging.",
                  changesRequested: true,
                }),
                note({ key: "comment:C1", body: "Typo in the label.", path: "pantry.md" }),
              ],
              pullRequest: pullRequest({ checks: [failing("test")], review: "changes-requested" }),
            };

            await watcher.check();
            const review = await wokeUp(threads, 2);

            assert.deepEqual(
              [review.checks, review.changesRequested, review.comments],
              [[], true, 2],
              "a changes-requested review wakes the owner with its comments, bots included",
            );

            const reviewPrompt = seen.findLast((prompt) => prompt.includes("Chef watches"));

            assert.ok(reviewPrompt?.includes("Rename the jar before merging."));
            assert.ok(reviewPrompt?.includes("Typo in the label."));
            assert.ok(reviewPrompt?.includes("coderabbitai[bot] requested changes"));

            forge = {
              ...forge,
              pullRequest: pullRequest({
                checks: [failing("test")],
                review: "changes-requested",
                mergeable: "conflicting",
              }),
            };

            await watcher.check();
            const conflict = await wokeUp(threads, 3);

            assert.equal(conflict.conflict, "main");
            assert.ok(
              seen
                .findLast((prompt) => prompt.includes("Chef watches"))
                ?.includes("The pull request conflicts with main."),
            );

            for (const [index, commit] of ["c0ffee0002", "c0ffee0003"].entries()) {
              forge = {
                ...forge,
                pullRequest: pullRequest({ headCommit: commit, checks: [failing("lint")] }),
              };

              await watcher.check();
              assert.deepEqual((await wokeUp(threads, 4 + index)).checks, ["lint"]);
            }

            assert.equal(wakeUpsIn(threads).length, pullRequestWakeUpLimit);
            forge = {
              ...forge,
              pullRequest: pullRequest({ headCommit: "c0ffee0004", checks: [failing("lint")] }),
            };

            await watcher.check();
            assert.equal(wakeUpsIn(threads).length, pullRequestWakeUpLimit, "the cap holds");
            assert.equal((await watches())[0]?.status, "paused");

            assert.equal(
              await threads.manager.send({
                type: "send-message",
                missionId: mission.id,
                prompt: "Keep at it.",
                model: fakeModel,
                effort: null,
                approvalMode: "auto",
                context: { mentions: [], attachmentIds: [] },
              }),
              "started",
            );

            await threads.until(() => threads.outcomes(mission.id).length === 7);
            assert.equal((await watches())[0]?.status, "watching", "a user message resets the cap");

            await watcher.check();
            assert.deepEqual((await wokeUp(threads, 6)).checks, ["lint"]);
            assert.equal((await watches())[0]?.wakeUps, 1);

            const send = (prompt: string) =>
              threads.manager.send({
                type: "send-message",
                missionId: mission.id,
                prompt,
                model: fakeModel,
                effort: null,
                approvalMode: "auto",
                context: { mentions: [], attachmentIds: [] },
              });

            assert.equal(await send("Hold the pass fixture:busy"), "started");
            await threads.next(
              (event): event is Extract<ThreadEvent, { type: "tool-activity" }> =>
                event.type === "tool-activity" &&
                event.status === "running" &&
                event.missionId === mission.id,
            );

            const busyRun = threads.events.findLast(
              (event) =>
                event.type === "message-start" &&
                event.role === "user" &&
                event.missionId === mission.id,
            )?.runId;

            forge = {
              ...forge,
              pullRequest: pullRequest({ headCommit: "c0ffee0004", checks: [failing("format")] }),
            };

            await watcher.check();
            await threads.until(() => wakeUpsIn(threads).length === 7);
            assert.equal(
              wakeUpsIn(threads)[6]?.runId,
              busyRun,
              "a wake-up during the owner's turn steers it",
            );

            await writeFile(gate, "");
            assert.deepEqual((await wokeUp(threads, 7)).checks, ["format"]);

            await watcher.close();
            await threads.manager.close();

            forge = {
              ...forge,
              pullRequest: pullRequest({ headCommit: "c0ffee0005", checks: [failing("build")] }),
            };

            const stopped = watcherFor(null);

            await stopped.check();
            await stopped.close();
            assert.deepEqual(
              (await database.undeliveredWakeUps(mission.id)).map((wakeUp) => wakeUp.wakeUp.checks),
              [["build"]],
              "a wake-up is saved before it is delivered",
            );

            threads = new Threads(database, dataDirectory, accounts);
            watcher = watcherFor(threads);
            await threads.manager.recover();
            assert.deepEqual(
              (await wokeUp(threads, 1)).checks,
              ["build"],
              "a saved wake-up reaches the owner after a restart",
            );

            await watcher.check();
            await watcher.check();
            assert.equal(
              wakeUpsIn(threads).length,
              1,
              "no event wakes the owner twice, restart or not",
            );

            forge = {
              status: "unavailable",
              message: "Install GitHub CLI (gh).",
              rateLimited: false,
            };

            await watcher.check();
            assert.deepEqual(
              (await watches()).map((watch) => [watch.status, watch.message]),
              [["unavailable", "Install GitHub CLI (gh)."]],
              "forge errors show as the watch status",
            );

            const before = watcher.interval;

            forge = { status: "unavailable", message: "Rate limited.", rateLimited: true };
            await watcher.check();
            assert.equal(watcher.interval, before * 2, "the watcher backs off when rate-limited");
            await watcher.check();
            assert.equal(watcher.interval, before * 4);
            assert.equal(wakeUpsIn(threads).length, 1, "forge errors never wake the owner");

            forge = {
              status: "found",
              repository: "octo/pantry",
              pullRequest: pullRequest({ headCommit: "c0ffee0005", state: "merged" }),
              notes: [],
            };

            await watcher.check();
            assert.equal(watcher.interval, before, "a successful check ends the back-off");
            assert.deepEqual(
              (await watches()).map((watch) => [watch.status, watch.message]),
              [["ended", "Merged"]],
            );

            const afterMerge = calls;

            await watcher.check();
            assert.equal(calls, afterMerge, "a merged pull request is no longer checked");

            const second = await threads.manager.start({
              type: "start-mission",
              projectId,
              agentAccountId,
              model: fakeModel,
              effort: null,
              approvalMode: "auto",
              mode: "checkout",
              prompt: "Clean the shelves.",
              context: { mentions: [], attachmentIds: [] },
              ownerBotId: null,
            });

            await threads.completed(second);
            forge = { status: "none" };
            await watcher.check();
            assert.equal((await watches(second.id)).length, 1);

            await database.setMissionWatchPullRequests(second.id, false);
            const beforeOff = calls;

            await watcher.check();
            assert.deepEqual(await watches(second.id), [], "turning watching off stops it");
            assert.equal(calls, beforeOff);

            await database.setMissionWatchPullRequests(second.id, null);
            await watcher.check();
            assert.equal((await watches(second.id)).length, 1);
            await database.setMissionArchived(second.id, true);
            await watcher.check();
            assert.deepEqual(await watches(second.id), [], "archiving a mission stops watching");

            await database.setThreadSettings({ watchPullRequests: false });
            await watcher.check();
            assert.deepEqual(await watches(), [], "the Settings default turns watching off");

            await watcher.close();
            await threads.manager.close();
            assert.deepEqual(threads.failures, []);
            assert.deepEqual(watchFailures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Failing checks, review comments and conflicts woke the mission's owner once each, within the cap reset by a user message, across a restart, and watching stopped on merge, when turned off and on archive.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
