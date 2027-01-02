/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { agentLine } from "../src/agent-line";

test("a line names the agent, and reads as a sentence of its own in a mission with no agent", () => {
  const lines = (name: string | null) =>
    ["is working", "is waiting for you", "has a question", "wants to run a command"].map(
      (predicate) => agentLine(name, predicate),
    );

  expect(lines("Dev")).toEqual([
    "Dev is working",
    "Dev is waiting for you",
    "Dev has a question",
    "Dev wants to run a command",
  ]);

  expect(lines(null)).toEqual([
    "Working",
    "Waiting for you",
    "Has a question",
    "Wants to run a command",
  ]);
});
