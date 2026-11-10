/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type { ActivityEvents } from "@chef/database";

import { activityDays } from "../src/insights/activity";

const missionId = "8f8c1bde-8e0b-4c0f-9a3e-0f1c2b3a4d5e";
const firstRun = "0d6f1c6a-31f1-4c1e-8b55-6f2a4c8e9b10";
const secondRun = "5b1e7d2c-9a44-4f0b-a6c3-2e8d7f1a0c99";

function at(day: number, hour: number) {
  return new Date(2026, 9, day, hour).toISOString();
}

function usage(
  runId: string,
  sequence: number,
  createdAt: string,
  costUsd: number | null,
  durationMs: number,
): ActivityEvents["cumulativeUsage"][number] {
  return {
    missionId,
    runId,
    sequence,
    createdAt,
    type: "run-usage",
    phase: "response",
    sessionId: "session-1",
    report: { complete: true, costUsd, durationMs, apiDurationMs: null, models: [] },
  };
}

test("each local day receives only its share of a session's cumulative cost", () => {
  const days = activityDays(
    {
      missionStarts: [at(14, 9)],
      prompts: [at(14, 9), at(15, 10), at(15, 23)],
      cumulativeUsage: [
        usage(firstRun, 3, at(13, 22), 0.5, 1_000),
        usage(firstRun, 4, at(14, 9), 1.25, 4_000),
        usage(secondRun, 9, at(15, 10), 2, 3_000),
        usage(secondRun, 12, at(15, 23), null, 5_000),
      ],
    },
    at(14, 0),
  );

  expect(days).toEqual([
    { date: "2026-10-14", missions: 1, prompts: 1, durationMs: 4_000, costUsd: 0.75 },
    { date: "2026-10-15", missions: 0, prompts: 2, durationMs: 5_000, costUsd: 0.75 },
  ]);
});
