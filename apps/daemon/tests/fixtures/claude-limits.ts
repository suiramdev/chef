import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ConversationEvent, RunLimit } from "@chef/domain";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { ConversationManager } from "../../src/conversations";
import { attempt, runPromise } from "../../src/errors";

const execute = promisify(execFile);
const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-native-limits-")));
const originalEnvironment = { ...process.env };
let database: Database | undefined;
let conversations: ConversationManager | undefined;

const report: RunLimit = {
  state: "reached",
  window: "five-hour",
  resetsAt: "2023-11-14T22:13:20.000Z",
  extraUsageState: null,
  extraUsageResetsAt: null,
};

const scenario = (phase: "metadata" | "response" | "delegation") =>
  `fixture:usage-limit=${JSON.stringify({
    phase,
    info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 1_700_000_000 },
  })}`;

await runPromise(
  Effect.acquireUseRelease(
    Effect.void,
    () =>
      attempt(async () => {
        // This is an owned Node process; no inherited account/profile/credential source survives.
        for (const key of Object.keys(process.env)) delete process.env[key];

        const bin = path.join(directory, "bin");
        await mkdir(bin);
        const executable = path.join(bin, "claude");
        await copyFile(process.argv[2]!, executable);
        await chmod(executable, 0o700);
        await symlink(process.execPath, path.join(bin, "node"));
        Object.assign(process.env, {
          HOME: directory,
          TMPDIR: directory,
          PATH: `${bin}${path.delimiter}${originalEnvironment.PATH ?? ""}`,
          CHEF_FIXTURE_NATIVE_STATE_DIR: path.join(directory, "native-state"),
          CHEF_FIXTURE_AUTH_SOURCE_ROOT: directory,
        });

        const filename = path.join(directory, "chef.sqlite");
        database = await openDatabase(filename);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const accounts = new AgentAccountManager(database, dataDirectory);
        const accountId = await accounts.create("claude", "Claude limit profile");
        const loginCommand = (await accounts.status(accountId)).loginCommand;

        if (!loginCommand) throw new Error("The owned native fixture has no login command.");
        await execute("/bin/sh", ["-c", loginCommand]);

        const projectId = await database.createProject("Native usage limits", []);
        const published: ConversationEvent[] = [];
        const childRuns = new Set<string>();
        const errors: unknown[] = [];
        const approvalResponses: Promise<void>[] = [];
        let finished = Promise.withResolvers<ConversationEvent>();
        conversations = new ConversationManager(database, dataDirectory, accounts, {
          publish: (event) => {
            published.push(event);

            if (event.type === "run-started") childRuns.add(event.runId);
            if (event.type === "approval-requested")
              approvalResponses.push(
                conversations!.respond(event.threadId, event.approvalId, "allow"),
              );

            if (
              event.type === "run-status" &&
              (event.status === "completed" || event.status === "failed") &&
              !childRuns.has(event.runId)
            )
              finished.resolve(event);
          },
          snapshotChanged: async () => {
            await database!.snapshot();
          },
          reportError: (cause) => errors.push(cause),
        });

        const completed: {
          threadId: string;
          replay: Awaited<ReturnType<ConversationManager["replay"]>>;
        }[] = [];

        for (const phase of ["metadata", "response", "delegation"] as const) {
          finished = Promise.withResolvers<ConversationEvent>();
          const prompt =
            phase === "delegation"
              ? `fixture:delegate=${JSON.stringify([{ task: scenario("delegation"), tools: ["Read"] }])}`
              : scenario(phase);

          const thread = await conversations.start({
            type: "start-conversation",
            projectId,
            agentAccountId: accountId,
            prompt,
            mode: "checkout",
            repositoryIds: [],
          });

          const terminal = await finished.promise;
          await Promise.all(approvalResponses);
          const replay = await conversations.replay(thread.id);
          const limits = replay.events.filter(
            (event): event is Extract<ConversationEvent, { type: "run-limit" }> =>
              event.type === "run-limit",
          );

          assert.deepEqual(
            limits.map((event) => event.report),
            [report],
          );

          assert.equal(limits[0]!.phase, phase);
          assert.equal(replay.thread.agentAccountId, accountId);
          assert.equal(terminal.type, "run-status");
          assert.equal(
            terminal.type === "run-status" ? terminal.status : null,
            phase === "delegation" ? "completed" : "failed",
          );

          assert.ok(limits[0]!.sequence < terminal.sequence);
          assert.deepEqual(
            published.filter((event) => event.threadId === thread.id && event.type === "run-limit"),
            limits,
          );

          if (phase === "delegation") {
            const child = replay.events.find((event) => event.type === "run-started");
            assert.equal(limits[0]!.runId, child?.runId);
            assert.notEqual(limits[0]!.runId, terminal.runId);
            assert.equal(child?.type === "run-started" ? child.parentRunId : null, terminal.runId);
          } else assert.equal(limits[0]!.runId, terminal.runId);

          completed.push({ threadId: thread.id, replay });
        }

        assert.deepEqual(errors, []);
        await conversations.close();
        conversations = undefined;
        await database.close();
        database = await openDatabase(filename);
        conversations = new ConversationManager(
          database,
          dataDirectory,
          new AgentAccountManager(database, dataDirectory),
          {
            publish: (event) => published.push(event),
            snapshotChanged: async () => {
              await database!.snapshot();
            },
            reportError: (cause) => errors.push(cause),
          },
        );

        for (const saved of completed)
          assert.deepEqual(await conversations.replay(saved.threadId), saved.replay);

        process.stdout.write(
          "Native usage limits persisted before terminal outcomes in metadata, response and delegation; exact replay and account ownership survived a real Node database reopen.\n",
        );
      }),
    () =>
      Effect.promise(async () => {
        if (conversations) await conversations.close();
        if (database) await database.close();
        for (const key of Object.keys(process.env))
          if (!Object.hasOwn(originalEnvironment, key)) delete process.env[key];

        Object.assign(process.env, originalEnvironment);
        await rm(directory, { recursive: true, force: true });
      }),
  ),
);
