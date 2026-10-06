/// <reference types="bun-types" />

import { beforeAll, describe, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { ConversationEvent, TerminalSession, ThreadLayout } from "@chef/domain";
import { Snapshot } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../src/errors";

const StoredSnapshot = Snapshot.pipe(Schema.omit("projectsDirectory"));

const Replay = Schema.Struct({
  events: Schema.Array(ConversationEvent),
  cursor: Schema.Int,
  watermark: Schema.Int,
});

const NativeSession = Schema.NullOr(
  Schema.Struct({ sessionId: Schema.String, cwd: Schema.NullOr(Schema.String) }),
);

const Proof = Schema.Struct({
  seeded: Schema.Struct({
    machineId: Schema.UUID,
    projectId: Schema.UUID,
    repositoryId: Schema.UUID,
    claudeThreadId: Schema.UUID,
    terminalThreadId: Schema.UUID,
    nativeSessionId: Schema.UUID,
    terminalSessionId: Schema.UUID,
    executionId: Schema.UUID,
    cwd: Schema.String,
    marker: Schema.String,
    historyPrompt: Schema.String,
    historyReply: Schema.String,
    events: Schema.Array(ConversationEvent),
    layout: ThreadLayout,
  }),
  initial: StoredSnapshot,
  nativeSession: NativeSession,
  history: Replay,
  terminal: Schema.Struct({
    session: TerminalSession,
    events: Schema.Array(Schema.Unknown),
    cursor: Schema.Int,
    watermark: Schema.Int,
  }),
  afterUpdate: StoredSnapshot,
  reservations: Schema.Array(Schema.Literal("fulfilled", "rejected")),
  afterRejected: StoredSnapshot,
  unchangedHistory: Replay,
  reopened: StoredSnapshot,
  reopenedSession: NativeSession,
  reopenedHistory: Replay,
  duplicateDefaultRejected: Schema.Boolean,
  foreignKeyRejected: Schema.Boolean,
  userVersion: Schema.Int,
});

let proof: typeof Proof.Type;

beforeAll(async () => {
  proof = await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-account-sqlite-node-"))),
      (directory) =>
        attempt(async () => {
          await promisify(execFile)(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/agent-accounts.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${path.join(directory, "agent-accounts.mjs")}`,
            "--external",
            "better-sqlite3",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await promisify(execFile)(
            "node",
            [path.join(directory, "agent-accounts.mjs")],
            { maxBuffer: 2 * 1024 * 1024 },
          );

          return Schema.decodeUnknownSync(Schema.parseJson(Proof))(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 30_000);

describe("persisted native default agent accounts", () => {
  test("committed Claude-only schema attaches the default without losing any native identity or history", () => {
    const { seeded, initial } = proof;
    const claude = initial.agentAccounts.find((account) => account.harnessId === "claude")!;

    expect(proof.userVersion).toBe(2);
    expect(
      initial.agentAccounts.map((account) => [account.harnessId, account.configDirectory]),
    ).toEqual([
      ["claude", null],
      ["codex", null],
    ]);

    expect(initial.machine.id).toBe(seeded.machineId);
    expect(initial.lastProjectId).toBe(seeded.projectId);
    expect(initial.lastThreadId).toBe(seeded.claudeThreadId);
    expect(initial.disabledForgeHosts).toEqual([
      { provider: "github", hostname: "disabled.example.invalid" },
    ]);

    expect(initial.threads.find((thread) => thread.id === seeded.claudeThreadId)).toMatchObject({
      id: seeded.claudeThreadId,
      projectId: seeded.projectId,
      name: "Existing Claude Thread",
      harnessId: "claude",
      agentAccountId: claude.id,
      mode: "checkout",
      layout: seeded.layout,
      workspaces: [
        { repositoryId: seeded.repositoryId, branch: "legacy/account", workspacePath: seeded.cwd },
      ],
    });

    expect(initial.threads.find((thread) => thread.id === seeded.terminalThreadId)).toMatchObject({
      harnessId: null,
      agentAccountId: null,
      layout: seeded.layout,
    });

    expect(proof.nativeSession).toEqual({ sessionId: seeded.nativeSessionId, cwd: seeded.cwd });
    expect(proof.history.events).toEqual(seeded.events);
    expect(proof.terminal.session).toMatchObject({
      id: seeded.terminalSessionId,
      threadId: seeded.terminalThreadId,
      executionId: seeded.executionId,
      repositoryId: seeded.repositoryId,
      status: "exited",
    });

    expect(proof.terminal.events).toEqual([
      {
        type: "data",
        sessionId: seeded.terminalSessionId,
        executionId: seeded.executionId,
        sequence: 1,
        data: "Historical terminal output.\r\n",
      },
    ]);
  });

  test("ordinary Thread updates cannot reassign native ownership or turn a terminal Thread into a conversation", () => {
    const original = proof.initial.threads.find(
      (thread) => thread.id === proof.seeded.claudeThreadId,
    )!;

    expect(proof.afterUpdate.threads.find((thread) => thread.id === original.id)).toEqual({
      ...original,
      name: "Renamed native Thread",
    });

    expect(
      proof.afterUpdate.threads.find((thread) => thread.id === proof.seeded.terminalThreadId),
    ).toEqual(proof.initial.threads.find((thread) => thread.id === proof.seeded.terminalThreadId));
  });

  test("missing, mismatched and changed associations reject before reserving a run or changing history", () => {
    expect(proof.reservations).toEqual(["rejected", "rejected", "rejected"]);
    expect(proof.afterRejected).toEqual(proof.afterUpdate);
    expect(proof.unchangedHistory).toEqual(proof.history);
    expect(proof.duplicateDefaultRejected).toBe(true);
    expect(proof.foreignKeyRejected).toBe(true);
  });

  test("a second real database open retains the exact accounts, associations, session, history and Sessions", () => {
    expect(proof.reopened).toEqual(proof.afterUpdate);
    expect(proof.reopened.agentAccounts).toEqual(proof.initial.agentAccounts);
    expect(proof.reopenedSession).toEqual(proof.nativeSession);
    expect(proof.reopenedHistory).toEqual(proof.history);
  });
});
