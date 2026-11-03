/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { defaultTaskLayout, type Task } from "@chef/domain";
import { Effect, Option, Stream } from "effect";

import type { runEngineTurn, TurnRequest } from "../src/agents";
import type { EngineEvent } from "../src/engines/Engine";
import type { LiveRun } from "../src/threads";
import type { ApprovalPolicy } from "../src/threads/ApprovalBroker";
import {
  type ChildLaunch,
  delegationResultLimit,
  delegationTaskLimit,
  DelegationService,
  maxActiveChildren,
} from "../src/threads/DelegationService";
import type { EventBody } from "../src/threads/EventProjector";

const task: Task = {
  id: randomUUID(),
  projectId: randomUUID(),
  harnessId: "claude-code",
  agentAccountId: null,
  model: null,
  effort: null,
  fastMode: false,
  approvalMode: "ask",
  planMode: false,
  name: "Delegation",
  mode: "worktree",
  workspaces: [],
  layout: defaultTaskLayout,
  lastActivityAt: new Date(0).toISOString(),
  lastReadAt: null,
  archivedAt: null,
};

const launch: ChildLaunch = {
  executable: "claude",
  environment: {},
  model: null,
  effort: null,
  fastMode: false,
  launchArguments: [],
  autoCompactWindow: null,
  cwd: "/work/repo",
  directories: [],
  protectedDirectories: ["/repo"],
  approvalScope: { cwd: "/work/repo", workspaces: [] },
  context: "Context",
};

function run(parent?: LiveRun): LiveRun {
  return {
    id: randomUUID(),
    task,
    controller: new AbortController(),
    approvals: new Map(),
    finished: Promise.resolve(),
    events: Promise.resolve(),
    parent,
    children: new Map(),
    ended: false,
    status: "running",
  };
}

function harness(reply: readonly EngineEvent[] = []) {
  const requests: TurnRequest[] = [];
  const policies: ApprovalPolicy[] = [];
  const emitted: EventBody[] = [];

  const runTurn: typeof runEngineTurn = (request, consume) => {
    requests.push(request);

    return Effect.runPromise(
      Effect.scoped(
        consume({
          events: Stream.fromIterable(reply),
          startTurn: () => Effect.void,
          interrupt: () => Effect.void,
          respond: () => Effect.void,
          resumeToken: Effect.succeed(Option.none()),
        }),
      ),
    );
  };

  const service = new DelegationService({
    database: { beginChildRun: async () => [] },
    runTurn,
    closing: () => false,
    permission: (_run, policy) => {
      policies.push(policy);

      return async () => ({ decision: "allow" });
    },
    emit: async (_run, events) => {
      emitted.push(...events);
    },
    serialize: (_run, work) => work(),
    track: async (_run, update) => update(),
    publish: () => {},
    reportError: (cause) => {
      throw cause;
    },
  });

  const parent = run();

  return {
    parent,
    requests,
    policies,
    emitted,
    delegate: (task: string, tools?: readonly string[]) =>
      service.delegation(parent, launch).run(task, tools, undefined),
  };
}

test("refuses tasks outside the length limit and tools outside the delegable set", async () => {
  const { delegate, requests } = harness();

  for (const task of ["  ", "x".repeat(delegationTaskLimit + 1)])
    expect(await delegate(task)).toEqual({
      text: `Describe the delegated task in 1 to ${delegationTaskLimit} characters.`,
      isError: true,
    });

  expect((await delegate("Task", ["Read", "WebFetch"])).text).toContain("Refused: WebFetch.");
  expect((await delegate("Task", ["Read", "Read"])).text).toContain("Refused: duplicate tools.");
  expect(requests).toEqual([]);

  expect((await delegate("x".repeat(delegationTaskLimit))).isError).toBe(false);
  expect(requests[0]?.tools).toEqual(["Read", "Grep", "Glob"]);
});

test("refuses a delegation while the maximum of children is active", async () => {
  const { parent, delegate, requests } = harness();

  for (let index = 0; index < maxActiveChildren; index += 1) {
    const child = run(parent);
    parent.children.set(child.id, child);
  }

  expect(await delegate("Task")).toEqual({
    text: `At most ${maxActiveChildren} delegated runs can be active at once. Wait for one to finish, then delegate again.`,
    isError: true,
  });

  expect(requests).toEqual([]);

  parent.children.values().next().value!.ended = true;

  expect((await delegate("Task")).isError).toBe(false);
  expect(parent.children.size).toBe(maxActiveChildren);
});

test("truncates the child's reply and forwards the protected directories", async () => {
  const { delegate, emitted, policies, requests } = harness([
    { type: "message.delta", text: "a".repeat(delegationResultLimit) },
    { type: "message.delta", text: "overflow" },
    { type: "turn.completed" },
  ]);

  expect(await delegate("Task", ["Edit"])).toEqual({
    text: "a".repeat(delegationResultLimit),
    isError: false,
  });

  expect(policies).toEqual([{ scope: launch.approvalScope, protectedDirectories: ["/repo"] }]);
  expect(requests[0]).toMatchObject({ protectedDirectories: ["/repo"], tools: ["Edit"] });
  expect(emitted.at(-1)).toEqual({ type: "run-status", status: "completed", message: null });
});
