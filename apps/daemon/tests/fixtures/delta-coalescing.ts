import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { ThreadManager } from "../../src/threads";
import type { Coalescing } from "../../src/threads/EventProjector";
import { startMessage, text } from "../controlled-claude";

const execute = promisify(execFile);
const executable = process.argv[2]!;
const tokens = Array.from({ length: 200 }, (_, index) => `token-${index} `);

async function streamReply(
  database: Database,
  dataDirectory: string,
  projectId: string,
  agentAccountId: string,
  coalescing: Coalescing | undefined,
) {
  const appended: ThreadEvent[] = [];
  const counted: Database = {
    ...database,
    appendThreadEvent: async (input) => {
      const event = await database.appendThreadEvent(input);

      appended.push(event);

      return event;
    },
  };

  const finished = Promise.withResolvers<void>();
  const failures: unknown[] = [];
  const manager = new ThreadManager(
    counted,
    dataDirectory,
    new AgentAccountManager(counted, dataDirectory),
    {
      publish: (event) => {
        if (
          event.type === "run-status" &&
          ["completed", "failed", "cancelled", "interrupted"].includes(event.status)
        )
          finished.resolve();
      },
      snapshotChanged: async () => undefined,
      reportError: (cause) => failures.push(cause),
    },
    coalescing,
  );

  const mission = await manager.start({
    type: "start-mission",
    projectId,
    agentAccountId,
    model: null,
    effort: null,
    fastMode: false,
    approvalMode: "ask",
    mode: "checkout",
    prompt: JSON.stringify({ steps: [startMessage("msg-tokens"), ...tokens.map(text)] }),
    context: { mentions: [], attachmentIds: [] },
  });

  await finished.promise;
  await manager.close();
  assert.deepEqual(failures, []);

  const events: ThreadEvent[] = [];

  for (let cursor = 0; ;) {
    const replay = await database.threadReplay(mission.id, cursor);

    events.push(...replay.events);

    if (replay.cursor >= replay.watermark || replay.events.length === 0) break;
    cursor = replay.cursor;
  }

  const assistant = events.find(
    (event) => event.type === "message-start" && event.role === "assistant",
  );

  assert.ok(assistant?.type === "message-start");
  assert.ok(events.some((event) => event.type === "run-status" && event.status === "completed"));

  const deltas = events.flatMap((event) =>
    event.type === "message-delta" && event.messageId === assistant.messageId ? [event.text] : [],
  );

  return {
    text: deltas.join(""),
    deltaRows: deltas.length,
    appends: appended.filter((event) => event.runId === assistant.runId).length,
  };
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-delta-coalescing-")))),
    (directory) =>
      attempt(async () => {
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|GIT_)/i.test(key)) delete process.env[key];

        Object.assign(process.env, {
          HOME: directory,
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
        });

        const checkout = path.join(directory, "pantry");
        await mkdir(checkout);
        const git = (...args: string[]) => execute("git", ["-C", checkout, ...args]);

        await git("init", "--initial-branch=main");
        await git(
          "-c",
          "user.name=Chef",
          "-c",
          "user.email=chef@example.invalid",
          "commit",
          "--allow-empty",
          "-m",
          "Initial",
        );

        const repository = await inspectRepository(checkout);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        const measured = await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const agentAccountId = (await database.snapshot()).agentAccounts.find(
              (account) => account.harnessId === "claude" && account.configDirectory === null,
            )!.id;

            assert.ok(
              await database.setAgentAccountRuntime({
                agentAccountId,
                binaryPath: executable,
                launchArguments: [],
                autoCompactWindow: null,
              }),
            );

            return {
              tokens: tokens.join(""),
              perDelta: await streamReply(database, dataDirectory, projectId, agentAccountId, {
                window: "50 millis",
                size: 1,
              }),
              coalesced: await streamReply(
                database,
                dataDirectory,
                projectId,
                agentAccountId,
                undefined,
              ),
            };
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(JSON.stringify(measured));
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
