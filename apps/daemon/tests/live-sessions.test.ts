/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { Effect, Option, Stream } from "effect";

import { LiveSessions } from "../src/agents/live-sessions";
import type { AgentManager } from "../src/agents/request";
import { adapterDriver } from "../src/engines/adapter/driver";
import type { AccountRuntime } from "../src/engines/adapter/runtime";
import type { EngineDriver, EngineSession, OpenSessionInput } from "../src/engines/engine";
import { runPromise } from "../src/shared/errors";

const idleSession: EngineSession = {
  events: Stream.empty,
  startTurn: () => Effect.void,
  interrupt: () => Effect.void,
  respond: () => Effect.void,
  resumeToken: Effect.succeed(Option.none()),
  reusable: Effect.succeed(true),
  contextCurrent: Effect.succeed(true),
};

const manager: AgentManager = {
  list: async () => ({ text: "[]", isError: false }),
  create: async () => ({ text: "", isError: false }),
  update: async () => ({ text: "", isError: false }),
  remove: async () => ({ text: "", isError: false }),
};

test("a kept session reopens when the run's skill scope or agent tools change", async () => {
  const opened: OpenSessionInput[] = [];
  const driver: EngineDriver = {
    ...adapterDriver,
    openSession: (input) =>
      Effect.sync(() => {
        opened.push(input);

        return idleSession;
      }),
  };

  const sessions = new LiveSessions();
  const owner = { threadId: "thread", missionId: "mission", agent: "bot" };
  // SAFETY: the fingerprint reads only the account id, and the fake driver never touches the runtime.
  const input = (overrides: Partial<OpenSessionInput>): OpenSessionInput => ({
    runtime: { agentAccountId: "account" } as AccountRuntime,
    environment: {},
    workspace: { cwd: "/kitchen" },
    options: { model: null, effort: null },
    resume: Option.none(),
    ...overrides,
  });

  const lease = (overrides: Partial<OpenSessionInput>) =>
    runPromise(Effect.scoped(Effect.asVoid(sessions.lease(owner, driver, input(overrides)))));

  await lease({ skills: { type: "all" } });
  await lease({ skills: { type: "all" } });

  expect(opened).toHaveLength(1);

  await lease({ skills: { type: "selected", names: ["larder"] } });
  await lease({ skills: { type: "selected", names: ["larder"] } });

  expect(opened).toHaveLength(2);

  await lease({ skills: { type: "selected", names: ["larder"] }, agentManager: manager });

  expect(opened).toHaveLength(3);
  expect(opened.map(({ skills }) => skills?.type)).toEqual(["all", "selected", "selected"]);

  await sessions.close();
});

test("idle sessions close largest first once their transcripts outgrow the limit, after compacting", async () => {
  const steps: string[] = [];
  const sizes: Record<string, number> = { broth: 30, feast: 80, salad: 15 };
  const driver: EngineDriver = {
    ...adapterDriver,
    openSession: (input) =>
      Effect.gen(function* () {
        const name = input.workspace.cwd;

        yield* Effect.addFinalizer(() => Effect.sync(() => steps.push(`close ${name}`)));

        return {
          ...idleSession,
          transcriptBytes: Effect.succeed(sizes[name] ?? 0),
          compactIdle: Effect.sync(() => {
            steps.push(`compact ${name}`);

            return false;
          }),
        };
      }),
  };

  const sessions = new LiveSessions({ idleTranscriptBytes: 50 });
  // SAFETY: the fingerprint reads only the account id, and the fake driver never touches the runtime.
  const runtime = { agentAccountId: "account" } as AccountRuntime;

  const run = (name: string) =>
    runPromise(
      Effect.scoped(
        Effect.asVoid(
          sessions.lease({ threadId: name, missionId: name }, driver, {
            runtime,
            environment: {},
            workspace: { cwd: name },
            options: { model: null, effort: null },
            resume: Option.none(),
          }),
        ),
      ),
    );

  const until = async (step: string) => {
    while (!steps.includes(step)) await new Promise((resolve) => setImmediate(resolve));
  };

  await run("broth");
  await run("feast");
  await until("close feast");
  await run("salad");
  await until("compact salad");

  expect(steps).toEqual(["compact broth", "compact feast", "close feast", "compact salad"]);

  await sessions.close();

  expect(steps.slice(4).sort()).toEqual(["close broth", "close salad"]);
});
