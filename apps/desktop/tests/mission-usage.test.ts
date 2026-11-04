/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ThreadEvent, RunUsage } from "@chef/domain";

import { projectMissionUsage } from "../src/renderer/pages/mission/model/mission-usage";

function report(costUsd: number, tokens: number): RunUsage {
  return {
    complete: true,
    costUsd,
    durationMs: 100,
    apiDurationMs: 50,
    models: [
      {
        model: "reported-model",
        costUsd,
        inputTokens: tokens,
        outputTokens: tokens * 2,
        cacheReadTokens: tokens * 3,
        cacheWriteTokens: tokens * 4,
      },
    ],
  };
}

function history() {
  const events: ThreadEvent[] = [];
  const append = (
    runId: string,
    body:
      | {
          type: "run-usage";
          phase: "metadata" | "response" | "delegation";
          sessionId: string | null;
          report: RunUsage | null;
        }
      | { type: "run-status"; status: "completed" | "running" | "failed"; message: null },
  ) => {
    events.push({
      missionId: "mission",
      runId,
      sequence: events.length + 1,
      createdAt: "2026-10-06",
      ...body,
    });
  };

  return { events, append };
}

describe("mission reported usage", () => {
  test("replaces resumed session counters while adding preparation and delegated sessions", () => {
    const { events, append } = history();
    append("first", {
      type: "run-usage",
      phase: "metadata",
      sessionId: "plan-1",
      report: report(1, 10),
    });

    append("first", {
      type: "run-usage",
      phase: "response",
      sessionId: "thread",
      report: report(2, 20),
    });

    append("child", {
      type: "run-usage",
      phase: "delegation",
      sessionId: "child-session",
      report: report(3, 30),
    });

    append("child", { type: "run-status", status: "completed", message: null });
    append("first", { type: "run-status", status: "completed", message: null });
    append("second", {
      type: "run-usage",
      phase: "metadata",
      sessionId: "plan-2",
      report: report(4, 40),
    });

    append("second", {
      type: "run-usage",
      phase: "response",
      sessionId: "thread",
      report: report(7, 70),
    });

    append("second", { type: "run-status", status: "completed", message: null });
    const usage = projectMissionUsage(events);

    expect(usage.costUsd).toBe(15);
    expect(usage.modelCosts).toEqual([{ model: "reported-model", costUsd: 15, partial: false }]);

    expect(usage.tokens).toEqual({
      inputTokens: 150,
      outputTokens: 300,
      cacheReadTokens: 450,
      cacheWriteTokens: 600,
    });

    expect(usage.durationMs).toBe(500);
    expect(usage.partial).toBe(false);
  });

  test("missing historical and unfinished query reports remain partial, not free", () => {
    const { events, append } = history();
    append("old", { type: "run-status", status: "completed", message: null });

    expect(projectMissionUsage(events).costUsd).toBeNull();
    expect(projectMissionUsage(events).partial).toBe(true);

    append("new", {
      type: "run-usage",
      phase: "metadata",
      sessionId: "plan",
      report: report(1, 10),
    });

    append("new", { type: "run-usage", phase: "response", sessionId: null, report: null });
    append("new", { type: "run-status", status: "failed", message: null });
    const usage = projectMissionUsage(events);

    expect(usage.costUsd).toBe(1);
    expect(usage.partial).toBe(true);
    expect(usage.tokensPartial).toBe(true);
    expect(usage.modelCosts).toEqual([{ model: "reported-model", costUsd: 1, partial: true }]);
  });

  test("counter resets and zeroed error reports do not erase observed usage", () => {
    const { events, append } = history();
    append("first", {
      type: "run-usage",
      phase: "response",
      sessionId: "session",
      report: report(5, 50),
    });

    append("first", { type: "run-status", status: "completed", message: null });
    append("second", {
      type: "run-usage",
      phase: "response",
      sessionId: "session",
      report: { ...report(0, 0), complete: false },
    });

    append("second", { type: "run-status", status: "failed", message: null });
    const usage = projectMissionUsage(events);

    expect(usage.costUsd).toBe(5);
    expect(usage.tokens?.inputTokens).toBe(50);
    expect(usage.partial).toBe(true);
    expect(usage.modelCosts).toEqual([{ model: "reported-model", costUsd: 5, partial: true }]);
  });

  test("absent model reports never become invented main-loop token totals", () => {
    const { events, append } = history();
    append("run", {
      type: "run-usage",
      phase: "response",
      sessionId: "session",
      report: { ...report(0, 0), models: [] },
    });

    append("run", { type: "run-status", status: "completed", message: null });
    const usage = projectMissionUsage(events);

    expect(usage.costUsd).toBe(0);
    expect(usage.tokens).toBeNull();
    expect(usage.tokensPartial).toBe(true);
    expect(usage.modelCosts).toEqual([]);
  });

  test.each([null, 0, 3])(
    "a resumed model cost of %s preserves the known subtotal and reports incompleteness",
    (nextCost) => {
      const { events, append } = history();
      append("first", {
        type: "run-usage",
        phase: "response",
        sessionId: "session",
        report: { ...report(8, 80), models: report(5, 50).models },
      });

      append("first", { type: "run-status", status: "completed", message: null });
      append("second", {
        type: "run-usage",
        phase: "response",
        sessionId: "session",
        report: {
          ...report(8, 80),
          models: report(5, 50).models.map((model) => ({ ...model, costUsd: nextCost })),
        },
      });

      append("second", { type: "run-status", status: "completed", message: null });
      const usage = projectMissionUsage(events);

      expect(usage.costUsd).toBe(8);
      expect(usage.modelCosts).toEqual([{ model: "reported-model", costUsd: 5, partial: true }]);

      expect(usage.partial).toBe(nextCost !== null);
    },
  );

  test("independent model reports retain partial subtotals and distinguish unknown from zero", () => {
    const { events, append } = history();
    append("first", {
      type: "run-usage",
      phase: "response",
      sessionId: "first-session",
      report: report(2, 20),
    });

    append("first", { type: "run-status", status: "completed", message: null });
    append("child", {
      type: "run-usage",
      phase: "delegation",
      sessionId: "child-session",
      report: {
        ...report(3, 30),
        models: report(3, 30).models.flatMap((model) => [
          { ...model, costUsd: null },
          { ...model, model: "unknown-model", costUsd: null },
          { ...model, model: "free-model", costUsd: 0 },
        ]),
      },
    });

    append("child", { type: "run-status", status: "completed", message: null });
    const usage = projectMissionUsage(events);

    expect(usage.costUsd).toBe(5);
    expect(usage.modelCosts).toEqual([
      { model: "reported-model", costUsd: 2, partial: true },
      { model: "unknown-model", costUsd: null, partial: true },
      { model: "free-model", costUsd: 0, partial: false },
    ]);
  });

  test("a running Run makes otherwise complete model costs partial", () => {
    const { events, append } = history();
    append("run", {
      type: "run-usage",
      phase: "metadata",
      sessionId: "plan",
      report: report(1, 10),
    });

    append("run", { type: "run-status", status: "running", message: null });

    expect(projectMissionUsage(events).modelCosts).toEqual([
      { model: "reported-model", costUsd: 1, partial: true },
    ]);
  });
});
