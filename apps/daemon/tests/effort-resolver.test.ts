/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { EffortLevel, RunUsage } from "@chef/domain";
import { Schema } from "effect";

import type { JudgeQuestion } from "../src/engines/adapter/judge";
import {
  resolveAutoEffort,
  type EffortJudge,
  type TurnProgress,
} from "../src/threads/effort-resolver";

interface StubOptions {
  levels?: readonly EffortLevel[];
  withoutJudge?: boolean;
  choice?: string;
  withoutAnswer?: boolean;
}

interface Stub {
  runtime: EffortJudge;
  questions: JudgeQuestion[];
  calls: () => number;
}

const spent: RunUsage = {
  complete: true,
  costUsd: null,
  durationMs: 1,
  apiDurationMs: null,
  models: [],
};

const decodeState = Schema.decodeUnknownSync(
  Schema.Struct({ progress: Schema.optional(Schema.Unknown) }),
);

const stateOf = ({ state }: JudgeQuestion) => decodeState(state);

function stub(options: StubOptions): Stub {
  const questions: JudgeQuestion[] = [];

  return {
    questions,
    calls: () => questions.length,
    runtime: {
      modelEffortLevels: async () => options.levels ?? ["low", "medium", "high", "xhigh", "max"],
      judge: async (question) => {
        questions.push(question);

        if (options.withoutJudge) return { choice: undefined, usage: null };

        return {
          choice: options.withoutAnswer ? undefined : (options.choice ?? "high"),
          usage: spent,
        };
      },
    },
  };
}

const xhigh: EffortLevel = "xhigh";
const max: EffortLevel = "max";

const base = {
  model: "anthropic/claude",
  prompt: "Refactor the authentication layer across the daemon, protocol and desktop.",
  ceiling: xhigh,
  signal: new AbortController().signal,
};

function offeredCriteria(questions: JudgeQuestion[]): string[] {
  return Object.keys(questions[0]!.criteria);
}

describe("resolveAutoEffort", () => {
  test("offers only the band up to the ceiling and never offers max by default", async () => {
    const { runtime, questions } = stub({ choice: "high" });

    const resolved = await resolveAutoEffort({ ...base, runtime });

    expect(resolved.level).toBe("high");

    const offered = offeredCriteria(questions);

    expect(offered).toEqual(["low", "medium", "high", "xhigh"]);
    expect(offered).not.toContain("max");
    expect(offered).not.toContain("off");
  });

  test("a max ceiling admits max when the model exposes it", async () => {
    const { runtime, questions } = stub({ choice: "max" });

    const resolved = await resolveAutoEffort({ ...base, runtime, ceiling: max });

    expect(resolved.level).toBe("max");
    expect(offeredCriteria(questions)).toContain("max");
  });

  test("clamps a judge pick above the ceiling back down to the ceiling", async () => {
    const { runtime } = stub({ choice: "max" });

    const resolved = await resolveAutoEffort({ ...base, runtime, ceiling: xhigh });

    expect(resolved.level).toBe("xhigh");
  });

  test("skips the judge entirely for a low-signal prompt", async () => {
    const { runtime, calls } = stub({});

    const resolved = await resolveAutoEffort({ ...base, runtime, prompt: "thanks!" });

    expect(resolved.level).toBeUndefined();
    expect(calls()).toBe(0);
  });

  test("skips the judge when only one tier is eligible", async () => {
    const { runtime, calls } = stub({ levels: ["low"] });

    const resolved = await resolveAutoEffort({ ...base, runtime });

    expect(resolved.level).toBe("low");
    expect(calls()).toBe(0);
  });

  test("falls back when no judge can answer", async () => {
    const { runtime } = stub({ withoutJudge: true });

    const resolved = await resolveAutoEffort({ ...base, runtime });

    expect(resolved.level).toBeUndefined();
    expect(resolved.usage).toBeNull();
  });

  test("reports usage but no level when the judge cannot decide", async () => {
    const { runtime } = stub({ withoutAnswer: true });

    const resolved = await resolveAutoEffort({ ...base, runtime });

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

    const { runtime, questions } = stub({});

    await resolveAutoEffort({ ...base, runtime });
    await resolveAutoEffort({ ...base, runtime, progress });

    const [first, rejudged] = questions.map(({ instructions }) => instructions);

    expect(first).not.toContain("already under way");
    expect(rejudged?.startsWith(first!)).toBe(true);
    expect(rejudged).toEndWith("Judge the problem as it now stands.");
    expect(stateOf(questions[0]!).progress).toBeUndefined();
    expect(stateOf(questions[1]!).progress).toMatchObject({
      reason: "agent",
      agentRequest: { direction: "raise", reason: "It only fails under load, in CI." },
      currentEffort: "low",
    });
  });

  test("a running turn is re-judged even when its original prompt was an acknowledgement", async () => {
    const { runtime, calls } = stub({});

    await resolveAutoEffort({
      ...base,
      runtime,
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
