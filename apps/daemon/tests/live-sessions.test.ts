/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { Effect, Option, Stream } from "effect";

import { LiveSessions } from "../src/agents/live-sessions";
import type { AgentManager } from "../src/agents/request";
import type { EngineDriver, EngineSession, OpenSessionInput } from "../src/engines/engine";
import type { PiAccountRuntime } from "../src/engines/pi/account-runtime";
import { piDriver } from "../src/engines/pi/driver";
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
    ...piDriver,
    openSession: (input) =>
      Effect.sync(() => {
        opened.push(input);

        return idleSession;
      }),
  };

  const sessions = new LiveSessions();
  const owner = { threadId: "thread", missionId: "mission", agent: "bot" };
  // SAFETY: the fingerprint reads only the account id, and the fake driver never touches Pi.
  const input = (overrides: Partial<OpenSessionInput>): OpenSessionInput => ({
    pi: { agentAccountId: "account" } as PiAccountRuntime,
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
