/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { EffortLevel, RunUsage, ToolActivity } from "@chef/domain";
import { Effect } from "effect";

import type { EngineEvent, TurnEffortControl } from "../src/engines/engine";
import {
  autoEffortMonitor,
  type AutoEffortMonitor,
  type EffortChange,
} from "../src/threads/auto-effort-monitor";
import type { ResolvedEffort, TurnProgress } from "../src/threads/effort-resolver";

const report: RunUsage = {
  complete: true,
  costUsd: 0.001,
  durationMs: 0,
  apiDurationMs: 0,
  models: [],
};

const tool = (callId: string, status: ToolActivity["status"], toolName = "bash"): EngineEvent => ({
  type: "tool.updated",
  activity: { callId, toolName, status, operation: {} },
});

interface Harness {
  readonly monitor: AutoEffortMonitor;
  readonly progress: TurnProgress[];
  readonly applied: EffortLevel[];
  readonly changes: EffortChange[];
  readonly usage: RunUsage[];
  readonly untilAsked: (count: number) => Promise<void>;
  readonly untilChanged: (count: number) => Promise<void>;
}

interface HarnessOptions {
  readonly keepsPromptCache?: boolean;
  readonly control?: false;
  readonly initial?: EffortLevel | null;
  readonly decide?: (progress: TurnProgress, signal: AbortSignal) => Promise<ResolvedEffort>;
}

function harness(options: HarnessOptions = {}): Harness {
  const progress: TurnProgress[] = [];
  const applied: EffortLevel[] = [];
  const changes: EffortChange[] = [];
  const usage: RunUsage[] = [];
  const waiters: Array<() => void> = [];
  const wake = () => waiters.splice(0).forEach((resume) => resume());

  const until = (done: () => boolean) =>
    new Promise<void>((resolve) => {
      const check = () => (done() ? resolve() : waiters.push(check));

      check();
    });

  const control: TurnEffortControl = {
    keepsPromptCache: Effect.succeed(options.keepsPromptCache ?? true),
    applyToRunningTurn: (effort) =>
      Effect.sync(() => {
        applied.push(effort);

        return true;
      }),
  };

  const monitor = autoEffortMonitor({
    control: options.control === false ? undefined : control,
    initial: options.initial === undefined ? "medium" : options.initial,
    resolve: async (asked, signal) => {
      progress.push(asked);
      wake();

      return options.decide ? options.decide(asked, signal) : { level: "xhigh", usage: report };
    },
    usage: async (recorded) => {
      usage.push(recorded);
    },
    changed: async (change) => {
      changes.push(change);
      wake();
    },
    signal: new AbortController().signal,
  });

  return {
    monitor,
    progress,
    applied,
    changes,
    usage,
    untilAsked: (count) => until(() => progress.length >= count),
    untilChanged: (count) => until(() => changes.length >= count),
  };
}

const fail = (monitor: AutoEffortMonitor, prefix: string, count = 3) => {
  for (let index = 0; index < count; index++)
    monitor.observe(tool(`${prefix}-${index}`, "failed", index % 2 ? "edit" : "bash"));
};

describe("Auto effort monitor", () => {
  test("a streak of failed tool calls re-judges the running turn and raises its effort", async () => {
    const run = harness();

    run.monitor.observe(tool("ok", "completed", "read"));
    run.monitor.observe(tool("a", "running"));
    fail(run.monitor, "a");
    await run.untilChanged(1);
    await run.monitor.close();

    expect(run.progress).toEqual([
      {
        reason: "tool-failures",
        steer: null,
        agentRequest: null,
        toolCalls: 4,
        consecutiveFailures: 3,
        failedToolNames: ["bash", "edit", "bash"],
        current: "medium",
      },
    ]);

    expect(run.applied).toEqual(["xhigh"]);
    expect(run.usage).toEqual([report]);
    expect(run.changes).toEqual([{ effort: "xhigh", previous: "medium", reason: "tool-failures" }]);
  });

  test("a successful tool call breaks the streak, and a repeated update of one call counts once", async () => {
    const run = harness();

    fail(run.monitor, "a", 2);
    run.monitor.observe(tool("a-0", "failed"));
    run.monitor.observe(tool("ok", "completed"));
    fail(run.monitor, "b", 2);
    await run.monitor.close();

    expect(run.progress).toEqual([]);
    expect(run.applied).toEqual([]);
  });

  test("a steer re-judges the turn with the user's new message and can lower its effort", async () => {
    const run = harness({ initial: "high", decide: async () => ({ level: "low", usage: null }) });

    run.monitor.steered("Never mind the redesign, just rename the variable.");
    await run.untilChanged(1);
    await run.monitor.close();

    expect(run.progress.map(({ reason, steer }) => ({ reason, steer }))).toEqual([
      { reason: "steer", steer: "Never mind the redesign, just rename the variable." },
    ]);

    expect(run.applied).toEqual(["low"]);
    expect(run.changes).toEqual([{ effort: "low", previous: "high", reason: "steer" }]);
  });

  test("an acknowledgement steer carries no task, so it never asks the classifier", async () => {
    const run = harness();

    run.monitor.steered("thanks!");
    await run.monitor.close();

    expect(run.progress).toEqual([]);
  });

  test.each([
    ["the same level", "medium"],
    ["no decision", undefined],
  ] as const)(
    "%s leaves the running turn alone but still records the classifier's cost",
    async (_case, level) => {
      const run = harness({ decide: async () => ({ level, usage: report }) });

      run.monitor.steered("Also cover the empty list case.");
      await run.untilAsked(1);
      await run.monitor.close();

      expect(run.usage).toEqual([report]);
      expect(run.applied).toEqual([]);
      expect(run.changes).toEqual([]);
    },
  );

  test("a classifier that throws never fails the turn and changes nothing", async () => {
    const run = harness({
      decide: async () => {
        throw new Error("classifier unavailable");
      },
    });

    run.monitor.steered("It only fails under load, in CI.");
    await run.untilAsked(1);
    await run.monitor.close();

    expect(run.applied).toEqual([]);
    expect(run.changes).toEqual([]);
  });

  test("a model that would lose its prompt cache defers to the next turn without spending a classifier call", async () => {
    for (const run of [harness({ keepsPromptCache: false }), harness({ control: false })]) {
      run.monitor.steered("Actually this is a race in the scheduler.");
      fail(run.monitor, "a");
      await run.monitor.close();

      expect(run.progress).toEqual([]);
      expect(run.applied).toEqual([]);
      expect(run.changes).toEqual([]);
    }
  });

  test("a steer waiting behind a running classification is not replaced by a later failure streak", async () => {
    const first = Promise.withResolvers<ResolvedEffort>();
    let calls = 0;

    const run = harness({
      decide: async () => (++calls === 1 ? first.promise : { level: "max", usage: null }),
    });

    fail(run.monitor, "a");
    await run.untilAsked(1);
    run.monitor.steered("It only fails under load, in CI.");
    fail(run.monitor, "b");
    first.resolve({ level: "high", usage: null });
    await run.untilChanged(2);
    await run.monitor.close();

    expect(run.progress.map(({ reason, current }) => ({ reason, current }))).toEqual([
      { reason: "tool-failures", current: "medium" },
      { reason: "steer", current: "high" },
    ]);

    expect(run.applied).toEqual(["high", "max"]);
  });

  test("closing the monitor with its turn aborts a pending classification and changes nothing", async () => {
    const run = harness({
      decide: (_progress, signal) =>
        new Promise((resolve) =>
          signal.addEventListener("abort", () => resolve({ level: "max", usage: null }), {
            once: true,
          }),
        ),
    });

    run.monitor.steered("Rewrite it to be lock-free.");
    await run.untilAsked(1);
    await run.monitor.close();

    expect(run.applied).toEqual([]);
    expect(run.changes).toEqual([]);
  });

  test("an agent request has Auto re-judge the work with the agent's reason, and its decision is applied", async () => {
    const run = harness();

    expect(await run.monitor.requested("raise", "The race needs a deeper look.")).toEqual({
      text: "Auto set effort to xhigh from your next step.",
      isError: false,
    });

    await run.monitor.close();

    expect(run.progress).toEqual([
      {
        reason: "agent",
        steer: null,
        agentRequest: { direction: "raise", reason: "The race needs a deeper look." },
        toolCalls: 0,
        consecutiveFailures: 0,
        failedToolNames: [],
        current: "medium",
      },
    ]);

    expect(run.applied).toEqual(["xhigh"]);
    expect(run.usage).toEqual([report]);
    expect(run.changes).toEqual([
      {
        effort: "xhigh",
        previous: "medium",
        reason: "agent",
        note: "The race needs a deeper look.",
      },
    ]);
  });

  test.each([
    ["Auto judges the same level", "medium", "raise"],
    ["Auto judges the opposite direction", "low", "raise"],
    ["Auto cannot decide", undefined, "lower"],
  ] as const)("the level stays when %s", async (_case, level, direction) => {
    const run = harness({ decide: async () => ({ level, usage: null }) });
    const reply = await run.monitor.requested(direction, "It looks different now.");

    await run.monitor.close();

    expect(reply.isError).toBe(false);
    expect(reply.text).toEndWith("effort stays at medium.");
    expect(run.applied).toEqual([]);
    expect(run.changes).toEqual([]);
  });

  test("an agent request waits for Auto's pending decision and is judged from the level Auto set", async () => {
    const decision = Promise.withResolvers<ResolvedEffort>();
    let calls = 0;
    const run = harness({
      decide: async () => (++calls === 1 ? decision.promise : { level: "low", usage: null }),
    });

    run.monitor.steered("It only fails under load.");
    await run.untilAsked(1);

    const reply = run.monitor.requested("lower", "It is a one-line fix after all.");

    decision.resolve({ level: "xhigh", usage: null });
    await reply;
    await run.monitor.close();

    expect(run.progress.map(({ reason, current }) => ({ reason, current }))).toEqual([
      { reason: "steer", current: "medium" },
      { reason: "agent", current: "xhigh" },
    ]);

    expect(run.applied).toEqual(["xhigh", "low"]);
  });

  test("a turn that has ended refuses the agent's request without asking Auto", async () => {
    const run = harness();

    await run.monitor.close();

    expect(await run.monitor.requested("raise", "Too late.")).toEqual({
      text: "This turn can't change its effort now; effort stays at medium.",
      isError: true,
    });

    expect(run.progress).toEqual([]);
  });

  test("effort keeps changing for as long as the turn runs, with no per-turn limit", async () => {
    const levels: EffortLevel[] = ["high", "xhigh", "max", "low", "medium", "high", "low"];
    const run = harness({ decide: async () => ({ level: levels.shift(), usage: null }) });

    for (let round = 0; round < 5; round++) {
      run.monitor.steered(`Round ${round}: the fix broke another test.`);
      await run.untilChanged(round + 1);
    }

    expect((await run.monitor.requested("raise", "One more change of plan.")).isError).toBe(false);
    expect((await run.monitor.requested("lower", "And back.")).isError).toBe(false);

    await run.monitor.close();

    expect(run.progress).toHaveLength(7);
    expect(run.applied).toEqual(["high", "xhigh", "max", "low", "medium", "high", "low"]);
  });
});
