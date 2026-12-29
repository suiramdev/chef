/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type { ThreadEvent } from "@chef/domain";

import { rememberedHistories } from "../src/renderer/shared/lib/remembered-histories";

const said = (characters: number): ThreadEvent[] => [
  {
    missionId: "mission",
    runId: "run",
    sequence: 1,
    createdAt: "2026-12-29T00:00:00.000Z",
    type: "message-delta",
    messageId: "message",
    text: "x".repeat(characters),
  },
];

const kept = (histories: ReturnType<typeof remembering>, keys: string) =>
  [...keys].filter((key) => histories.has(key)).join("");

const remembering = (count: number, characters: number) =>
  rememberedHistories<ThreadEvent[]>((events) => events, { count, characters });

test("the least recently shown conversations go once there are too many or they hold too much text", () => {
  const histories = remembering(3, 100);

  for (const key of "abcd") histories.remember(key, said(10));

  expect(kept(histories, "abcd")).toBe("bcd");

  histories.remember("b", said(20));
  histories.remember("e", said(75));

  expect(kept(histories, "abcde")).toBe("be");
});

test("the latest conversation stays even when it alone passes the limit", () => {
  const histories = remembering(3, 100);

  histories.remember("a", said(10));
  histories.remember("b", said(500));

  expect(kept(histories, "ab")).toBe("b");
});
