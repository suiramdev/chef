/// <reference types="bun-types" />

import { beforeAll, describe, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  AgentAccount,
  ConversationEvent,
  TerminalSession,
  Thread,
  ThreadLayout,
} from "@chef/domain";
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

const TerminalReplay = Schema.Struct({
  session: TerminalSession,
  events: Schema.Array(Schema.Unknown),
  cursor: Schema.Int,
  watermark: Schema.Int,
});

const CrudProof = Schema.Struct({
  initial: StoredSnapshot,
  nativeSession: NativeSession,
  history: Replay,
  terminal: TerminalReplay,
  profile: AgentAccount,
  unused: AgentAccount,
  sameName: AgentAccount,
  creations: Schema.Array(Schema.Boolean),
  created: StoredSnapshot,
  renames: Schema.Array(Schema.Boolean),
  renamed: StoredSnapshot,
  associatedThread: Thread,
  associatedSession: NativeSession,
  associatedHistory: Replay,
  beforeGuards: StoredSnapshot,
  guards: Schema.Struct({
    duplicateCreate: Schema.Boolean,
    duplicateDefaultName: Schema.Boolean,
    duplicateRename: Schema.Boolean,
    duplicateDefaultRename: Schema.Boolean,
    unknownRename: Schema.Boolean,
    sameRename: Schema.Boolean,
    defaultRemovals: Schema.Array(Schema.Boolean),
    unknownRemoval: Schema.Boolean,
    activeRemoval: Schema.Boolean,
    completedRemoval: Schema.Boolean,
  }),
  validationFailures: Schema.Array(
    Schema.Struct({
      operation: Schema.String,
      status: Schema.Literal("fulfilled", "rejected"),
      message: Schema.NullOr(Schema.String),
    }),
  ),
  storageFailure: Schema.Literal("fulfilled", "rejected"),
  afterGuards: StoredSnapshot,
  unusedRemoval: Schema.Boolean,
  profileContents: Schema.String,
  removedFileContents: Schema.String,
  afterRemoval: StoredSnapshot,
  races: Schema.Array(
    Schema.Struct({
      order: Schema.Literal("reservation-first", "removal-first"),
      account: AgentAccount,
      thread: Thread,
      reservation: Schema.Literal("fulfilled", "rejected"),
      removed: Schema.Boolean,
      accountPresent: Schema.Boolean,
      storedThread: Schema.NullOr(Thread),
      replay: Schema.Literal("fulfilled", "rejected"),
      history: Schema.NullOr(Replay),
    }),
  ),
  final: StoredSnapshot,
  unchangedNativeSession: NativeSession,
  unchangedHistory: Replay,
  unchangedTerminal: TerminalReplay,
  unchangedAssociatedSession: NativeSession,
  unchangedAssociatedHistory: Replay,
  reopened: StoredSnapshot,
  reopenedNativeSession: NativeSession,
  reopenedHistory: Replay,
  reopenedTerminal: TerminalReplay,
  reopenedAssociatedSession: NativeSession,
  reopenedAssociatedHistory: Replay,
  reopenedFileContents: Schema.String,
  foreignKeyViolations: Schema.Array(Schema.Unknown),
  userVersion: Schema.Int,
});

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
  terminal: TerminalReplay,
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
  crud: CrudProof,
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

describe("additional isolated Claude account persistence", () => {
  test("creation persists trimmed Claude profiles with per-harness names and leaves native defaults unchanged", () => {
    const { initial, profile, unused, sameName, creations, created } = proof.crud;

    expect(creations).toEqual([true, true, true]);
    expect(created.agentAccounts).toHaveLength(initial.agentAccounts.length + 3);
    expect(created.agentAccounts.find((account) => account.id === profile.id)).toEqual({
      ...profile,
      name: "Work profile",
    });

    expect(created.agentAccounts.find((account) => account.id === unused.id)).toEqual(unused);
    expect(created.agentAccounts.find((account) => account.id === sameName.id)).toEqual(sameName);
    expect(created.agentAccounts.filter((account) => account.configDirectory === null)).toEqual(
      initial.agentAccounts,
    );

    expect(created).toEqual({ ...initial, agentAccounts: created.agentAccounts });
  });

  test("default and extra account names can be trimmed and renamed without changing identity or configuration", () => {
    const { initial, profile, created, renamed, renames } = proof.crud;

    expect(renames).toEqual([true, true, true]);
    expect(renamed.agentAccounts.find((account) => account.id === profile.id)).toEqual({
      ...profile,
      name: "Renamed work profile",
    });

    for (const account of initial.agentAccounts)
      expect(renamed.agentAccounts.find((item) => item.id === account.id)).toEqual({
        ...account,
        name: account.harnessId === "claude" ? "Personal Claude" : "Personal Codex",
      });

    expect(renamed).toEqual({ ...created, agentAccounts: renamed.agentAccounts });
  });

  test("duplicate and unknown mutations return false, invalid shapes reject, and storage failures are not hidden", () => {
    const { guards, validationFailures, storageFailure, beforeGuards, afterGuards } = proof.crud;

    expect(guards).toEqual({
      duplicateCreate: false,
      duplicateDefaultName: false,
      duplicateRename: false,
      duplicateDefaultRename: false,
      unknownRename: false,
      sameRename: true,
      defaultRemovals: [false, false],
      unknownRemoval: false,
      activeRemoval: false,
      completedRemoval: false,
    });

    expect(validationFailures.map(({ operation }) => operation)).toEqual([
      "create-native-default",
      "create-codex-profile",
      "create-blank-name",
      "create-long-name",
      "create-invalid-id",
      "rename-blank-name",
      "rename-long-name",
    ]);

    for (const failure of validationFailures) {
      expect(failure.status).toBe("rejected");
      expect(failure.message).toMatch(/account|profile/i);
      expect(failure.message).not.toMatch(/SQLITE|constraint|INSERT|UPDATE/i);
    }

    expect(storageFailure).toBe("rejected");
    expect(afterGuards).toEqual(beforeGuards);
  });

  test("removal refuses every native default and both active and completed Thread associations but preserves an unused profile's files", () => {
    const { unused, beforeGuards, afterRemoval, unusedRemoval } = proof.crud;

    expect(unusedRemoval).toBe(true);
    expect(afterRemoval).toEqual({
      ...beforeGuards,
      agentAccounts: beforeGuards.agentAccounts.filter((account) => account.id !== unused.id),
    });

    expect(proof.crud.removedFileContents).toBe(proof.crud.profileContents);
    expect(proof.crud.reopenedFileContents).toBe(proof.crud.profileContents);
  });

  test("account mutations do not alter existing Threads, native sessions, conversation history or terminal Sessions", () => {
    const crud = proof.crud;

    for (const thread of crud.initial.threads)
      expect(crud.final.threads.find((item) => item.id === thread.id)).toEqual(thread);

    expect(crud.final.sessions).toEqual(crud.initial.sessions);
    expect(crud.unchangedNativeSession).toEqual(crud.nativeSession);
    expect(crud.unchangedHistory).toEqual(crud.history);
    expect(crud.unchangedTerminal).toEqual(crud.terminal);
    expect(crud.unchangedAssociatedSession).toEqual(crud.associatedSession);
    expect(crud.unchangedAssociatedHistory).toEqual(crud.associatedHistory);
    expect(crud.final.threads.find((thread) => thread.id === crud.associatedThread.id)).toEqual(
      crud.associatedThread,
    );
  });

  test("concurrent run reservation and guarded removal cannot leave an orphan account association or partial history", () => {
    expect(proof.crud.races.map(({ order }) => order)).toEqual([
      "reservation-first",
      "removal-first",
    ]);

    for (const race of proof.crud.races) {
      if (race.reservation === "fulfilled") {
        expect(race.removed).toBe(false);
        expect(race.accountPresent).toBe(true);
        expect(race.storedThread).toEqual(race.thread);
        expect(race.replay).toBe("fulfilled");
        expect(race.history?.events.map(({ type }) => type)).toEqual([
          "message-start",
          "message-delta",
          "message-end",
          "run-status",
          "run-status",
        ]);

        expect(race.history?.watermark).toBe(5);
      } else {
        expect(race.removed).toBe(true);
        expect(race.accountPresent).toBe(false);
        expect(race.storedThread).toBeNull();
        expect(race.replay).toBe("rejected");
        expect(race.history).toBeNull();
      }
    }

    expect(proof.crud.foreignKeyViolations).toEqual([]);
  });

  test("reopening preserves CRUD rows and immutable associations without changing schema version or native history", () => {
    const crud = proof.crud;

    expect(crud.userVersion).toBe(2);
    expect(crud.reopened).toEqual(crud.final);
    expect(crud.reopenedNativeSession).toEqual(crud.nativeSession);
    expect(crud.reopenedHistory).toEqual(crud.history);
    expect(crud.reopenedTerminal).toEqual(crud.terminal);
    expect(crud.reopenedAssociatedSession).toEqual(crud.associatedSession);
    expect(crud.reopenedAssociatedHistory).toEqual(crud.associatedHistory);
  });
});
