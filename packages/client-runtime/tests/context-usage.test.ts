/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type { ContextUsage, ThreadEvent } from "@chef/domain";

import { projectContextUsage } from "../src/context-usage";

const at = { missionId: "mission", createdAt: "2026-12-21" };

const measured = (sequence: number, runId: string, usage: ContextUsage | null): ThreadEvent => ({
  ...at,
  sequence,
  runId,
  type: "context-usage",
  usage,
});

const window = (usedTokens: number): ContextUsage => ({ usedTokens, contextWindow: 200_000 });

test("a conversation shows its own latest request, not its child runs' or a rewound turn's", () => {
  const events: ThreadEvent[] = [
    measured(1, "first", window(10)),
    measured(2, "first", window(20)),
  ];

  expect(projectContextUsage([])).toBeNull();
  expect(projectContextUsage(events)).toEqual(window(20));

  events.push(
    {
      ...at,
      sequence: 3,
      runId: "child",
      type: "run-started",
      parentRunId: "first",
      mission: "Review",
      tools: [],
    },
    measured(4, "child", window(999)),
  );

  expect(projectContextUsage(events)).toEqual(window(20));

  events.push(measured(5, "second", window(30)));

  expect(projectContextUsage(events)).toEqual(window(30));

  events.push({ ...at, sequence: 6, runId: "second", type: "thread-rewound", runIds: ["second"] });

  expect(projectContextUsage(events)).toEqual(window(20));

  events.push(measured(7, "third", null));

  expect(projectContextUsage(events)).toBeNull();
});
