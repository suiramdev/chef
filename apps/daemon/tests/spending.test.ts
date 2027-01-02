/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type { GenerationUsage } from "@chef/database";
import type { RunUsage } from "@chef/domain";

import { spending } from "../src/insights/spending";

const firstMission = "8f8c1bde-8e0b-4c0f-9a3e-0f1c2b3a4d5e";
const secondMission = "2a7d0c4e-61b3-4f8a-9d2e-5c1b0a9f8e7d";
const firstRun = "0d6f1c6a-31f1-4c1e-8b55-6f2a4c8e9b10";
const secondRun = "5b1e7d2c-9a44-4f0b-a6c3-2e8d7f1a0c99";
const thirdRun = "c3e9a1b7-0f2d-4d6c-8e5a-7b4f1d0c2e93";

function report(costUsd: number | null, model = "openai/gpt-5", outputTokens = 10): RunUsage {
  return {
    complete: true,
    costUsd,
    durationMs: 1_000,
    apiDurationMs: null,
    models: [
      {
        model,
        costUsd,
        inputTokens: 100,
        outputTokens,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
  };
}

function usage(
  missionId: string,
  runId: string,
  phase: GenerationUsage["missionUsage"][number]["phase"],
  sessionId: string,
  value: RunUsage | null,
  createdAt = "2026-10-01T09:00:00.000Z",
): GenerationUsage["missionUsage"][number] {
  return {
    missionId,
    runId,
    sequence: 1,
    createdAt,
    type: "run-usage",
    phase,
    sessionId,
    report: value,
  };
}

test("splits cost by generation kind, counting resumed sessions once", () => {
  const result = spending(
    {
      missionUsage: [
        usage(firstMission, firstRun, "metadata", "title-1", report(0.01, "openai/gpt-5-mini")),
        usage(firstMission, firstRun, "response", "main", null),
        usage(firstMission, firstRun, "response", "main", report(1)),
        usage(firstMission, secondRun, "response", "main", report(1.5, "openai/gpt-5", 25)),
        usage(firstMission, thirdRun, "delegation", "child", report(0.25)),
        usage(
          secondMission,
          thirdRun,
          "response",
          "other",
          report(0.5),
          "2026-09-30T08:00:00.000Z",
        ),
      ],
      standalone: [
        {
          kind: "rephrase",
          createdAt: "2026-10-02T09:00:00.000Z",
          report: report(0.02, "openai/gpt-5-mini"),
        },
        { kind: "draft", createdAt: "2026-10-02T10:00:00.000Z", report: report(0.04) },
        { kind: "draft", createdAt: "2026-10-02T11:00:00.000Z", report: report(0.06) },
        { kind: "commit-message", createdAt: "2026-10-02T12:00:00.000Z", report: report(0.01) },
      ],
    },
    new Map([
      [firstMission, "Fix the login form"],
      [secondMission, "Tidy the docs"],
    ]),
  );

  expect(result.costUsd).toBeCloseTo(2.39);
  expect(result.since).toBe("2026-09-30T08:00:00.000Z");
  expect(result.generations.map(({ kind, count }) => [kind, count])).toEqual([
    ["reply", 3],
    ["title", 1],
    ["delegation", 1],
    ["rephrase", 1],
    ["draft", 2],
    ["commit-message", 1],
    ["cook-assistant", 0],
    ["prompt-suggestion", 0],
    ["ai-review", 0],
    ["reading-guide", 0],
  ]);

  expect(result.generations.map((generation) => generation.costUsd)).toEqual([
    2, 0.01, 0.25, 0.02, 0.1, 0.01, 0, 0, 0, 0,
  ]);

  expect(result.missions).toEqual({
    count: 2,
    priciest: { missionId: firstMission, name: "Fix the login form", costUsd: 1.76 },
  });

  expect(result.models.map((model) => model.model)).toEqual(["openai/gpt-5", "openai/gpt-5-mini"]);

  expect(result.tokens.outputTokens).toBe(25 + 10 + 10 + 10 + 10 + 10 + 10 + 10);
});

test("reports an empty history as zero spend", () => {
  const result = spending({ missionUsage: [], standalone: [] }, new Map());

  expect(result.costUsd).toBe(0);
  expect(result.since).toBeNull();
  expect(result.missions).toEqual({ count: 0, priciest: null });
});
