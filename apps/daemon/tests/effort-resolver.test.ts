/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { EffortLevel } from "@chef/domain";
import type {
  ClassifierApi,
  ClassifierContext,
  ClassifierModel,
  ClassifierResult,
} from "@earendil-works/pi-ai";

import {
  resolveAutoEffort,
  type ClassifierRuntime,
  type TurnProgress,
} from "../src/threads/effort-resolver";

// SAFETY: the resolver reads only `provider` and `id` off the classifier model, so a two-field stand-in is enough for the tests.
const classifier = { provider: "typesafe", id: "jev-latest" } as ClassifierModel<ClassifierApi>;

interface StubOptions {
  levels?: readonly EffortLevel[];
  withoutClassifier?: boolean;
  choice?: string;
  stopReason?: ClassifierResult["stopReason"];
}

interface Stub {
  pi: ClassifierRuntime;
  contexts: ClassifierContext[];
  calls: () => number;
}

function stub(options: StubOptions): Stub {
  const levels = options.levels ?? ["low", "medium", "high", "xhigh", "max"];
  const contexts: ClassifierContext[] = [];
  let calls = 0;

  const pi: ClassifierRuntime = {
    modelEffortLevels: async () => levels,
    availableClassifier: async () => (options.withoutClassifier ? undefined : classifier),
    models: async () => ({
      classify: async (_model, context): Promise<ClassifierResult> => {
        calls++;
        contexts.push(context);

        return {
          api: "typesafe-system-one",
          provider: "typesafe",
          model: "jev-latest",
          answers: {
            effort: {
              type: "choice",
              choice: options.choice ?? "high",
              probabilities: {},
              confidence: 1,
            },
          },
          stopReason: options.stopReason ?? "stop",
          usage: {
            input: 10,
            output: 2,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 12,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
          timestamp: 0,
        };
      },
    }),
  };

  return { pi, contexts, calls: () => calls };
}

const xhigh: EffortLevel = "xhigh";
const max: EffortLevel = "max";

const base = {
  model: "anthropic/claude",
  prompt: "Refactor the authentication layer across the daemon, protocol and desktop.",
  ceiling: xhigh,
  signal: new AbortController().signal,
};

function offeredCriteria(contexts: ClassifierContext[]): string[] {
  return Object.keys(contexts[0]!.questions.effort.criteria);
}

describe("resolveAutoEffort", () => {
  test("offers only the band up to the ceiling and never offers max by default", async () => {
    const { pi, contexts } = stub({ choice: "high" });

    const resolved = await resolveAutoEffort({ ...base, pi });

    expect(resolved.level).toBe("high");

    const offered = offeredCriteria(contexts);

    expect(offered).toEqual(["low", "medium", "high", "xhigh"]);
    expect(offered).not.toContain("max");
    expect(offered).not.toContain("off");
  });

  test("a max ceiling admits max when the model exposes it", async () => {
    const { pi, contexts } = stub({ choice: "max" });

    const resolved = await resolveAutoEffort({ ...base, pi, ceiling: max });

    expect(resolved.level).toBe("max");
    expect(offeredCriteria(contexts)).toContain("max");
  });

  test("clamps a judge pick above the ceiling back down to the ceiling", async () => {
    const { pi } = stub({ choice: "max" });

    const resolved = await resolveAutoEffort({ ...base, pi, ceiling: xhigh });

    expect(resolved.level).toBe("xhigh");
  });

  test("skips the judge entirely for a low-signal prompt", async () => {
    const { pi, calls } = stub({});

    const resolved = await resolveAutoEffort({ ...base, pi, prompt: "thanks!" });

    expect(resolved.level).toBeUndefined();
    expect(calls()).toBe(0);
  });

  test("skips the judge when only one tier is eligible", async () => {
    const { pi, calls } = stub({ levels: ["low"] });

    const resolved = await resolveAutoEffort({ ...base, pi });

    expect(resolved.level).toBe("low");
    expect(calls()).toBe(0);
  });

  test("falls back when no classifier model is configured", async () => {
    const { pi, calls } = stub({ withoutClassifier: true });

    const resolved = await resolveAutoEffort({ ...base, pi });

    expect(resolved.level).toBeUndefined();
    expect(calls()).toBe(0);
  });

  test("reports usage but no level when the judge cannot decide", async () => {
    const { pi } = stub({ stopReason: "error" });

    const resolved = await resolveAutoEffort({ ...base, pi });

    expect(resolved.level).toBeUndefined();
    expect(resolved.usage).not.toBeNull();
  });

  test("re-judging a running turn adds its progress after the first judgement's unchanged instructions", async () => {
    const progress: TurnProgress = {
      reason: "agent",
      steer: null,
      agentRequest: { direction: "raise", reason: "It only fails under load, in CI." },
      toolCalls: 2,
      consecutiveFailures: 0,
      failedToolNames: [],
      current: "low",
    };

    const { pi, contexts } = stub({});

    await resolveAutoEffort({ ...base, pi });
    await resolveAutoEffort({ ...base, pi, progress });

    const [first, rejudged] = contexts.map((context) => context.questions.effort.instructions);

    expect(first).not.toContain("already under way");
    expect(rejudged?.startsWith(first!)).toBe(true);
    expect(rejudged).toEndWith("Judge the problem as it now stands.");
    expect(contexts[0]!.state.progress).toBeUndefined();
    expect(contexts[1]!.state.progress).toMatchObject({
      reason: "agent",
      agentRequest: { direction: "raise", reason: "It only fails under load, in CI." },
      currentEffort: "low",
    });
  });

  test("a running turn is re-judged even when its original prompt was an acknowledgement", async () => {
    const { pi, calls } = stub({});

    await resolveAutoEffort({
      ...base,
      pi,
      prompt: "thanks!",
      progress: {
        reason: "tool-failures",
        steer: null,
        agentRequest: null,
        toolCalls: 3,
        consecutiveFailures: 3,
        failedToolNames: ["bash", "bash", "bash"],
        current: "low",
      },
    });

    expect(calls()).toBe(1);
  });
});
