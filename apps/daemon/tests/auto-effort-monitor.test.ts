/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { EffortLevel, RunUsage, ToolActivity } from "@chef/domain";
import { Effect } from "effect";

import type { EngineEvent, TurnEffortControl } from "../src/engines/Engine";
import {
  autoEffortMonitor,
  type AutoEffortMonitor,
  type EffortChange,
} from "../src/threads/AutoEffortMonitor";
import type { ResolvedEffort, TurnProgress } from "../src/threads/EffortResolver";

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

  test("a turn re-judges itself at most 3 times", async () => {
    const levels: EffortLevel[] = ["high", "xhigh", "max", "low"];
    const run = harness({ decide: async () => ({ level: levels.shift(), usage: null }) });

    for (let round = 0; round < 3; round++) {
      run.monitor.steered(`Round ${round}: the fix broke another test.`);
      await run.untilChanged(round + 1);
    }

    run.monitor.steered("One more change of plan.");
    fail(run.monitor, "late");
    await run.monitor.close();

    expect(run.progress).toHaveLength(3);
    expect(run.applied).toEqual(["high", "xhigh", "max"]);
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

  test("the agent changes its own effort through the monitor, with its reason recorded", async () => {
    const run = harness();

    expect(await run.monitor.requested("high", "The race needs a deeper look.")).toEqual({
      text: "Effort is now high from your next step.",
      isError: false,
    });

    expect(await run.monitor.requested("high", "Still open.")).toEqual({
      text: "Effort is already high.",
      isError: false,
    });

    await run.monitor.close();

    expect(run.applied).toEqual(["high"]);
    expect(run.monitor.current()).toBe("high");
    expect(run.changes).toEqual([
      {
        effort: "high",
        previous: "medium",
        reason: "agent",
        note: "The race needs a deeper look.",
      },
    ]);
  });

  test("Auto and the agent share one budget of 3 effort changes per turn", async () => {
    const levels: EffortLevel[] = ["high", "xhigh"];
    const run = harness({ decide: async () => ({ level: levels.shift(), usage: null }) });

    run.monitor.steered("It only fails under load.");
    await run.untilChanged(1);
    run.monitor.steered("And only on the ARM runners.");
    await run.untilChanged(2);

    expect((await run.monitor.requested("low", "Found it, it is a typo.")).isError).toBe(false);

    const refused = await run.monitor.requested("medium", "One more.");

    run.monitor.steered("Now it fails everywhere.");
    await run.monitor.close();

    expect(refused).toEqual({
      text: "Effort has already changed 3 times in this turn; it stays at low.",
      isError: true,
    });

    expect(run.applied).toEqual(["high", "xhigh", "low"]);
    expect(run.progress).toHaveLength(2);
  });

  test("an agent change made while Auto is still deciding wins over Auto's stale decision", async () => {
    const decision = Promise.withResolvers<ResolvedEffort>();
    const run = harness({ decide: () => decision.promise });

    run.monitor.steered("It only fails under load.");
    await run.untilAsked(1);
    await run.monitor.requested("low", "It is a one-line fix after all.");
    decision.resolve({ level: "xhigh", usage: null });
    await run.monitor.close();

    expect(run.applied).toEqual(["low"]);
    expect(run.changes.map(({ reason }) => reason)).toEqual(["agent"]);
  });

  test("a turn that has ended refuses the agent's change", async () => {
    const run = harness();

    await run.monitor.close();

    expect(await run.monitor.requested("high", "Too late.")).toEqual({
      text: "This turn can't change its effort now.",
      isError: true,
    });

    expect(run.applied).toEqual([]);
  });
});
