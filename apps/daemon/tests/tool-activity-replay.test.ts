/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { ConversationEvent, Thread, type ToolActivity, UUID } from "@chef/domain";
import { decodeResponse } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../src/errors";

const ReplayProof = Schema.Struct({
  thread: Thread,
  oldRunId: UUID,
  parentRunId: UUID,
  childRunId: UUID,
  pages: Schema.Array(Schema.Array(ConversationEvent)),
  cursor: Schema.Number,
  watermark: Schema.Number,
  empty: Schema.Struct({
    events: Schema.Array(ConversationEvent),
    cursor: Schema.Number,
    watermark: Schema.Number,
  }),
});

function readNodeReplay(): Promise<typeof ReplayProof.Type> {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-tool-replay-node-"))),
      (directory) =>
        attempt(async () => {
          const entrypoint = fileURLToPath(
            new URL("./fixtures/durable-tool-activity.ts", import.meta.url),
          );

          await promisify(execFile)(process.execPath, [
            "build",
            entrypoint,
            "--target=node",
            "--format=esm",
            `--outfile=${path.join(directory, "durable-replay.mjs")}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@anthropic-ai/claude-agent-sdk",
            "--external",
            "@napi-rs/keyring",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          await mkdir(path.join(directory, "fixtures"));
          await copyFile(
            fileURLToPath(new URL("./fixtures/controlled-claude.mjs", import.meta.url)),
            path.join(directory, "fixtures", "controlled-claude.mjs"),
          );

          const { stdout } = await promisify(execFile)(
            "node",
            [path.join(directory, "durable-replay.mjs")],
            { maxBuffer: 2 * 1024 * 1024 },
          );

          return Schema.decodeUnknownSync(Schema.fromJsonString(ReplayProof))(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}

const identity = {
  threadId: "f8d4e2c3-f3eb-4df4-9c54-bd4ac7715349",
  runId: "f16059d9-0794-4217-a7cc-568686aa3545",
  sequence: 1,
  createdAt: "2026-10-06T12:00:00.000Z",
};

function wireActivity(activity: ToolActivity) {
  return {
    type: "conversation-event",
    conversationId: identity.threadId,
    event: { ...identity, type: "tool-activity", ...activity },
  };
}

const activityLifecycle = ({
  threadId,
  runId,
  type,
  callId,
  toolName,
  status,
  operation,
}: Extract<ConversationEvent, { type: "tool-activity" }>) => ({
  threadId,
  runId,
  type,
  callId,
  toolName,
  status,
  operation,
});

describe("durable tool activity at the database and protocol boundary", () => {
  test("replays complete per-Run lifecycles across restart and a 128-event boundary beside old transcript events", async () => {
    const { thread, oldRunId, parentRunId, childRunId, pages, cursor, watermark, empty } =
      await readNodeReplay();

    expect(pages.map((page) => page.length)).toEqual([128, 18]);
    expect(cursor).toBe(146);
    expect(watermark).toBe(146);

    const events = pages.flat();

    expect(events.map((event) => event.sequence)).toEqual(
      Array.from({ length: 146 }, (_, index) => index + 1),
    );

    expect(events.slice(0, 5).map((event) => event.type)).toEqual([
      "message-start",
      "message-delta",
      "message-end",
      "run-status",
      "run-status",
    ]);

    expect(events[1]).toMatchObject({
      runId: oldRunId,
      text: "Historical prompt before tool activity existed.",
    });

    const activities = events.filter((event) => event.type === "tool-activity");

    expect(activities).toHaveLength(132);

    for (let index = 0; index < 43; index++) {
      expect(activities.slice(index * 3, index * 3 + 3).map(activityLifecycle)).toEqual([
        {
          threadId: thread.id,
          runId: parentRunId,
          type: "tool-activity",
          callId: `durable-${index}`,
          toolName: "Bash",
          status: "pending",
          operation: {},
        },
        {
          threadId: thread.id,
          runId: parentRunId,
          type: "tool-activity",
          callId: `durable-${index}`,
          toolName: "Bash",
          status: "running",
          operation: { command: `printf tool-${index}` },
        },
        {
          threadId: thread.id,
          runId: parentRunId,
          type: "tool-activity",
          callId: `durable-${index}`,
          toolName: "Bash",
          status: "completed",
          operation: { command: `printf tool-${index}` },
        },
      ]);
    }

    expect(pages[0]?.at(-1)).toMatchObject({
      type: "tool-activity",
      callId: "durable-39",
      status: "pending",
      sequence: 128,
    });

    expect(pages[1]?.slice(0, 2)).toMatchObject([
      { callId: "durable-39", status: "running", sequence: 129 },
      { callId: "durable-39", status: "completed", sequence: 130 },
    ]);

    expect(activities.slice(-3).map(activityLifecycle)).toEqual([
      {
        threadId: thread.id,
        runId: childRunId,
        type: "tool-activity",
        callId: "child-read",
        toolName: "Read",
        status: "pending",
        operation: {},
      },
      {
        threadId: thread.id,
        runId: childRunId,
        type: "tool-activity",
        callId: "child-read",
        toolName: "Read",
        status: "running",
        operation: { path: "/workspace/child.ts" },
      },
      {
        threadId: thread.id,
        runId: childRunId,
        type: "tool-activity",
        callId: "child-read",
        toolName: "Read",
        status: "failed",
        operation: { path: "/workspace/child.ts" },
      },
    ]);

    expect(empty).toEqual({ events: [], cursor: 146, watermark: 146 });
  });

  for (const row of [
    { name: "call id", field: "callId", limit: 256 },
    { name: "tool label", field: "toolName", limit: 256 },
    { name: "command", field: "command", limit: 1024 },
    { name: "path", field: "path", limit: 1024 },
    { name: "pattern", field: "pattern", limit: 512 },
  ] as const) {
    test(`accepts the ${row.name} length boundary and rejects one character beyond it over the protocol`, () => {
      const activity: ToolActivity = {
        callId: "bounded-call",
        toolName: "Grep",
        status: "running",
        operation: { path: "/workspace", pattern: "needle" },
      };

      const atLimit =
        row.field === "callId" || row.field === "toolName"
          ? { ...activity, [row.field]: "x".repeat(row.limit) }
          : {
              ...activity,
              operation: { ...activity.operation, [row.field]: "x".repeat(row.limit) },
            };

      const overLimit =
        row.field === "callId" || row.field === "toolName"
          ? { ...activity, [row.field]: "x".repeat(row.limit + 1) }
          : {
              ...activity,
              operation: { ...activity.operation, [row.field]: "x".repeat(row.limit + 1) },
            };

      expect(
        decodeResponse(
          Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(
            JSON.stringify(wireActivity(atLimit)),
          ),
        ),
      ).toEqual(wireActivity(atLimit));

      expect(() => decodeResponse(wireActivity(overLimit))).toThrow();
    });
  }

  test("decodes historical approvals without call ids alongside correlated approvals and refuses fictional activity statuses", () => {
    const oldApproval = {
      ...identity,
      type: "approval-requested",
      approvalId: "approval-before-tools",
      toolName: "Bash",
      input: "printf safe",
    };

    expect(
      decodeResponse({
        type: "conversation-event",
        conversationId: identity.threadId,
        event: oldApproval,
      }),
    ).toEqual({
      type: "conversation-event",
      conversationId: identity.threadId,
      event: oldApproval,
    });

    const correlated = { ...oldApproval, approvalId: "approval-current", callId: "actual-tool-id" };

    expect(
      decodeResponse({
        type: "conversation-event",
        conversationId: identity.threadId,
        event: correlated,
      }),
    ).toEqual({
      type: "conversation-event",
      conversationId: identity.threadId,
      event: correlated,
    });

    for (const status of ["queued", "cancelled", "done"]) {
      expect(() =>
        decodeResponse({
          type: "conversation-event",
          conversationId: identity.threadId,
          event: {
            ...identity,
            type: "tool-activity",
            callId: "actual-tool-id",
            toolName: "Bash",
            status,
            operation: { command: "printf safe" },
          },
        }),
      ).toThrow();
    }
  });
});
