/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type { CompactionWindow } from "@chef/domain";

import { compactionOverrides } from "../src/engines/pi/compaction";

const model = (id: string, contextWindow: number, api = "anthropic-messages") => ({
  provider: "anthropic",
  id,
  api,
  contextWindow,
});

const opus = model("opus", 1_000_000);
const haiku = model("haiku", 200_000);
const routed = model("routed", 1_000_000, "pi-virtual");

const compactsAt = ({ id, contextWindow }: typeof opus, window: CompactionWindow) =>
  contextWindow -
  compactionOverrides([opus, haiku, routed], window)[`anthropic/${id}`]!.reserveTokens!;

test("a model compacts just before the chosen window, and never past its own", () => {
  expect(compactsAt(opus, "200k")).toBe(183_616);
  expect(compactsAt(opus, "400k")).toBe(383_616);
  expect(compactsAt(opus, "model-max")).toBe(983_616);
  expect(compactsAt(haiku, "200k")).toBe(183_616);
  expect(compactsAt(haiku, "400k")).toBe(183_616);
  expect(compactsAt(haiku, "model-max")).toBe(183_616);
});

test("a model that routes to others keeps Pi's reserve", () => {
  expect(compactsAt(routed, "200k")).toBe(983_616);
});
