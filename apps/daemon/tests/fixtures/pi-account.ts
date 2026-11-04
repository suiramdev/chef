import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import { Effect } from "effect";

import {
  AgentAccountError,
  AgentAccountManager,
  snapshotAgentAccount,
} from "../../src/agent-accounts";
import { EngineOptionUnsupported } from "../../src/engines/EngineOptions";
import { piDriver } from "../../src/engines/pi/PiDriver";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { ThreadManager } from "../../src/threads";

const execute = promisify(execFile);
const executable = process.argv[2]!;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-account-")))),
    (directory) =>
      attempt(async () => {
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|GIT_|PI_)/i.test(key)) delete process.env[key];

        const log = path.join(directory, "pi-log.jsonl");

        Object.assign(process.env, {
          HOME: directory,
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
          CHEF_PI_LOG: log,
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
        const filename = path.join(directory, "chef.sqlite");

        const database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            const accounts = new AgentAccountManager(database, dataDirectory);
            const agentAccountId = await accounts.create("pi", "  Pi  ");
            const account = (await database.snapshot()).agentAccounts.find(
              (item) => item.id === agentAccountId,
            )!;

            assert.deepEqual(account, {
              id: agentAccountId,
              harnessId: "pi",
              name: "Pi",
              enabled: true,
              configDirectory: null,
            });

            await assert.rejects(accounts.create("pi", "Second Pi"), /already added/);
            assert.equal(
              await database.createAgentAccount({ ...account, id: randomUUID() }),
              false,
            );

            assert.deepEqual(snapshotAgentAccount(account), {
              ...account,
              capabilities: piDriver.capabilities,
            });

            assert.ok(
              await database.setAgentAccountRuntime({
                agentAccountId,
                binaryPath: executable,
                launchArguments: [],
                autoCompactWindow: null,
              }),
            );

            const signal = new AbortController().signal;
            const status = await accounts.status(agentAccountId);

            assert.equal(status.available, true);
            assert.equal(status.authentication, "ready");
            assert.equal(status.authKind, "other");
            assert.equal(status.version, "1.3.0");

            const models = await accounts.models(agentAccountId, signal);

            assert.equal(models.status, "available");
            assert.deepEqual(
              models.models.map((model) => model.id),
              ["controlled/model", "other/plain"],
            );

            assert.equal((await accounts.usage(agentAccountId, signal)).status, "not-applicable");
            await assert.rejects(
              accounts.loginTarget(account),
              (cause) =>
                cause instanceof AgentAccountError &&
                cause.message === "Sign-in isn't available for Pi yet.",
            );

            assert.equal((await accounts.resolve(agentAccountId)).executable, executable);

            const events: ThreadEvent[] = [];
            const failures: unknown[] = [];
            let wake: (() => void) | undefined;
            const threads = new ThreadManager(database, dataDirectory, accounts, {
              publish: (event) => {
                events.push(event);
                wake?.();
              },
              snapshotChanged: async () => undefined,
              reportError: (cause) => failures.push(cause),
            });

            const projectId = await database.createProject("Pantry", [repository]);
            const command = {
              type: "start-mission" as const,
              projectId,
              agentAccountId,
              model: null,
              effort: null,
              fastMode: false,
              approvalMode: "auto" as const,
              mode: "checkout" as const,
              prompt: JSON.stringify({
                steps: [
                  {
                    type: "message_update",
                    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
                    assistantMessageEvent: {
                      type: "text_delta",
                      contentIndex: 0,
                      delta: "Hi from Pi.",
                    },
                  },
                ],
              }),
              context: { mentions: [], attachmentIds: [] },
            };

            await assert.rejects(
              threads.start({ ...command, approvalMode: "ask" }),
              (cause) =>
                cause instanceof EngineOptionUnsupported && cause.option === "approvalMode",
            );

            const mission = await threads.start(command);

            for (;;) {
              const ended = events.find(
                (event) =>
                  event.type === "run-status" &&
                  event.missionId === mission.id &&
                  ["completed", "failed", "cancelled", "interrupted"].includes(event.status),
              );

              if (ended?.type === "run-status") {
                assert.equal(ended.status, "completed", ended.message ?? undefined);

                break;
              }

              await new Promise<void>((resolve) => {
                wake = resolve;
              });
            }

            assert.equal(
              events
                .flatMap((event) =>
                  event.type === "message-delta" && event.missionId === mission.id
                    ? [event.text]
                    : [],
                )
                .at(-1),
              "Hi from Pi.",
            );

            assert.ok(
              failures.every(
                (cause) =>
                  cause instanceof EngineOptionUnsupported && cause.option === "structuredOutput",
              ),
            );

            const launches = (await readFile(log, "utf8"))
              .split("\n")
              .filter(Boolean)
              .map((line) => JSON.parse(line))
              .filter((entry) => entry.argv !== undefined);

            assert.ok(launches.some((entry) => entry.argv.includes("--no-approve")));

            console.log(
              JSON.stringify({
                status: status.authentication,
                models: models.models.length,
                failures: failures.length,
              }),
            );
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
