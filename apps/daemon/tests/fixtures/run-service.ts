import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import { defaultMissionLayout, type ThreadEvent, type Mission } from "@chef/domain";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { runEngineTurn } from "../../src/agents";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { ThreadError } from "../../src/threads";
import { AttachmentService } from "../../src/threads/AttachmentService";
import { makeGenerate } from "../../src/threads/Generation";
import { PromptAssembler } from "../../src/threads/PromptAssembler";
import { RunService } from "../../src/threads/RunService";
import { startMessage, text, type ControlledScenario } from "../controlled-claude";

const execute = promisify(execFile);
const executable = process.argv[2]!;

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const terminal: ReadonlySet<string> = new Set(["completed", "failed", "cancelled", "interrupted"]);

class Runs {
  readonly events: ThreadEvent[] = [];
  readonly threads = new Map<ThreadEvent, string>();
  readonly failures: unknown[] = [];
  readonly service: RunService;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string) {
    this.service = new RunService({
      database,
      dataDirectory,
      callbacks: {
        publish: (event, threadId) => {
          this.events.push(event);
          this.threads.set(event, threadId);

          for (const wake of this.waiting.splice(0)) wake();
        },
        snapshotChanged: async () => undefined,
        reportError: (cause) => this.failures.push(cause),
      },
      generate: makeGenerate(database),
      attachments: new AttachmentService(database, dataDirectory),
      prompts: new PromptAssembler(database, dataDirectory),
      runTurn: runEngineTurn,
    });
  }

  async next<T extends ThreadEvent>(match: (event: ThreadEvent) => event is T): Promise<T> {
    for (;;) {
      const found = this.events.find(match);

      if (found) return found;
      assert.deepEqual(this.failures, []);
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  finished(missionId: string, threadId = missionId) {
    return this.next(
      (event): event is RunStatus =>
        event.type === "run-status" &&
        event.missionId === missionId &&
        this.threads.get(event) === threadId &&
        terminal.has(event.status),
    );
  }

  lifecycle(missionId: string, threadId = missionId) {
    return this.events.flatMap((event) => {
      if (event.missionId !== missionId || this.threads.get(event) !== threadId) return [];

      if (event.type === "message-start") return [`message-start:${event.role}`];
      if (event.type === "run-status") return [`run-status:${event.status}`];

      return event.type === "message-end" ? ["message-end"] : [];
    });
  }
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-run-service-")))),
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

        await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const snapshot = await database.snapshot();
            const project = snapshot.projects.find((item) => item.id === projectId)!;
            const agentAccountId = snapshot.agentAccounts.find(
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

            const agent = await new AgentAccountManager(database, dataDirectory).resolve(
              agentAccountId,
            );

            const runs = new Runs(database, dataDirectory);
            const mission = (name: string): Mission => ({
              id: randomUUID(),
              projectId,
              name,
              mode: "checkout",
              harnessId: agent.account.harnessId,
              agentAccountId,
              model: null,
              effort: null,
              fastMode: false,
              approvalMode: "ask",
              planMode: false,
              workspaces: [],
              layout: defaultMissionLayout,
              lastActivityAt: new Date().toISOString(),
              lastReadAt: null,
              archivedAt: null,
            });

            const reserve = (
              target: Mission,
              scenario: ControlledScenario,
              create = true,
              threadId?: string,
            ) =>
              runs.service.reserve(
                target,
                project,
                agent,
                JSON.stringify(scenario),
                { mentions: [], attachmentIds: [] },
                create,
                new Map(),
                threadId,
              );

            const completed = mission("Completed run");
            await reserve(completed, {
              steps: [startMessage("msg-done"), text("The flour is on the top shelf.")],
            });

            assert.equal((await runs.finished(completed.id)).status, "completed");
            assert.deepEqual(runs.lifecycle(completed.id), [
              "message-start:user",
              "message-end",
              "run-status:preparing",
              "run-status:running",
              "message-start:assistant",
              "message-end",
              "run-status:completed",
            ]);

            const held = mission("Held run");
            await reserve(held, { holdOpen: true, steps: [text("Still working.")] });
            await runs.next(
              (event): event is Extract<ThreadEvent, { type: "message-start" }> =>
                event.type === "message-start" &&
                event.role === "assistant" &&
                event.missionId === held.id,
            );

            await assert.rejects(
              reserve(held, { steps: [text("A second run.")] }, false),
              (cause: unknown) =>
                cause instanceof ThreadError &&
                cause.message ===
                  "This thread already has an active run. Wait for it to finish or stop it first.",
            );

            assert.deepEqual(runs.service.activity(), [
              { missionId: held.id, threadId: held.id, status: "running" },
            ]);

            const second = await database.createThread(held.id);
            assert.deepEqual(await database.missionThreads(held.id), [held.id, second]);

            await reserve(
              held,
              { holdOpen: true, steps: [startMessage("msg-second"), text("Second thread.")] },
              false,
              second,
            );

            await runs.next(
              (event): event is Extract<ThreadEvent, { type: "message-delta" }> =>
                event.type === "message-delta" &&
                event.text === "Second thread." &&
                runs.threads.get(event) === second,
            );

            assert.deepEqual(
              runs.service
                .activity()
                .map((entry) => entry.threadId)
                .sort(),
              [held.id, second].sort(),
            );

            const primaryReplay = await database.threadReplay(held.id, 0);
            const secondReplay = await database.threadReplay(second, 0);
            assert.equal(secondReplay.events[0]?.sequence, 1);
            assert.ok(
              secondReplay.events.some(
                (event) => event.type === "message-delta" && event.text === "Second thread.",
              ),
            );

            assert.ok(
              primaryReplay.events.every(
                (event) => event.type !== "message-delta" || event.text !== "Second thread.",
              ),
            );

            await runs.service.cancel(second);
            assert.equal((await runs.finished(held.id, second)).status, "cancelled");
            assert.deepEqual(runs.service.activity(), [
              { missionId: held.id, threadId: held.id, status: "running" },
            ]);

            await runs.service.cancel(held.id);
            const cancelled = await runs.finished(held.id);

            assert.equal(cancelled.status, "cancelled");
            assert.deepEqual(runs.service.activity(), []);
            assert.deepEqual(runs.lifecycle(held.id, second), [
              "message-start:user",
              "message-end",
              "run-status:preparing",
              "run-status:running",
              "message-start:assistant",
              "message-end",
              "run-status:cancelled",
            ]);

            await assert.rejects(database.threadReplay(randomUUID(), 0), /Thread no longer exists/);

            assert.deepEqual(runs.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "RunService completed a run in order, rejected a busy Mission and cancelled a run.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
