/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ToolActivity } from "@chef/domain";

import { advanceTool, type ToolUpdate } from "../src/engines/tool-states";

const activity = (status: ToolActivity["status"], command?: string): ToolActivity => ({
  callId: "call",
  toolName: "Bash",
  status,
  operation: command === undefined ? {} : { command },
});

const update = (status: ToolActivity["status"], command?: string): ToolUpdate => ({
  callId: "call",
  toolName: "Bash",
  status,
  operation: command === undefined ? undefined : { command },
});

describe("tool state machine", () => {
  const rows: ReadonlyArray<{
    name: string;
    previous: ToolActivity | undefined;
    update: ToolUpdate;
    next: ToolActivity | undefined;
  }> = [
    {
      name: "a new call starts pending",
      previous: undefined,
      update: update("pending"),
      next: activity("pending"),
    },
    {
      name: "a new call may start running",
      previous: undefined,
      update: update("running", "ls"),
      next: activity("running", "ls"),
    },
    {
      name: "pending → running",
      previous: activity("pending"),
      update: update("running", "ls"),
      next: activity("running", "ls"),
    },
    {
      name: "pending → completed",
      previous: activity("pending"),
      update: update("completed"),
      next: activity("completed"),
    },
    {
      name: "running → completed keeps the operation",
      previous: activity("running", "ls"),
      update: update("completed"),
      next: activity("completed", "ls"),
    },
    {
      name: "running → failed keeps the operation",
      previous: activity("running", "ls"),
      update: update("failed"),
      next: activity("failed", "ls"),
    },
    {
      name: "running → running with a new operation",
      previous: activity("running", "ls"),
      update: update("running", "ls -la"),
      next: activity("running", "ls -la"),
    },
    {
      name: "running → running unchanged is dropped",
      previous: activity("running", "ls"),
      update: update("running"),
      next: undefined,
    },
    {
      name: "running never rewinds to pending",
      previous: activity("running", "ls"),
      update: update("pending"),
      next: undefined,
    },
    {
      name: "pending → pending is dropped",
      previous: activity("pending"),
      update: update("pending", "ls"),
      next: undefined,
    },
    {
      name: "completed never resurrects",
      previous: activity("completed", "ls"),
      update: update("running", "rm"),
      next: undefined,
    },
    {
      name: "failed never completes",
      previous: activity("failed"),
      update: update("completed"),
      next: undefined,
    },
    {
      name: "completed → completed is dropped",
      previous: activity("completed"),
      update: update("completed"),
      next: undefined,
    },
    {
      name: "the first tool name wins",
      previous: activity("pending"),
      update: { ...update("running"), toolName: "Renamed" },
      next: activity("running"),
    },
    {
      name: "an empty call id is ignored",
      previous: undefined,
      update: { ...update("pending"), callId: "" },
      next: undefined,
    },
    {
      name: "an empty tool name is ignored",
      previous: undefined,
      update: { ...update("pending"), toolName: "" },
      next: undefined,
    },
    {
      name: "a 256-character call id is kept",
      previous: undefined,
      update: { ...update("pending"), callId: "c".repeat(256) },
      next: { ...activity("pending"), callId: "c".repeat(256) },
    },
    {
      name: "a 257-character call id is ignored",
      previous: undefined,
      update: { ...update("pending"), callId: "c".repeat(257) },
      next: undefined,
    },
    {
      name: "a 257-character tool name is ignored",
      previous: undefined,
      update: { ...update("pending"), toolName: "t".repeat(257) },
      next: undefined,
    },
  ];

  for (const row of rows)
    test(row.name, () => {
      expect(advanceTool(row.previous, row.update)).toEqual(row.next);
    });
});
