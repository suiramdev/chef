/// <reference types="bun-types" />

import { beforeAll, describe, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { AgentAccount, ThreadEvent, TerminalSession, MissionLayout, UUID } from "@chef/domain";
import { Snapshot } from "@chef/protocol";
import { Effect, Schema, Struct } from "effect";

import { removeClaudeProfileDirectories } from "../src/agents/accounts";
import { attempt, runPromise } from "../src/shared/errors";
import { runNodeDaemonFixture } from "./node-daemon";

const StoredSnapshot = Snapshot.mapFields(
  Struct.omit([
    "projectsDirectory",
    "activity",
    "promptQueues",
    "draftAssists",
    "mcpServers",
    "revision",
  ]),
);

const Replay = Schema.Struct({
  events: Schema.Array(ThreadEvent),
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

const Settled = Schema.Literals(["fulfilled", "rejected"]);

const Proof = Schema.Struct({
  legacy: Schema.Struct({
    seeded: Schema.Struct({
      machineId: UUID,
      projectId: UUID,
      repositoryId: UUID,
      threadMissionId: UUID,
      terminalMissionId: UUID,
      terminalSessionId: UUID,
      executionId: UUID,
      cwd: Schema.String,
      events: Schema.Array(ThreadEvent),
      layout: MissionLayout,
    }),
    initial: StoredSnapshot,
    nativeSession: NativeSession,
    history: Replay,
    terminal: TerminalReplay,
    afterUpdate: StoredSnapshot,
    reservations: Schema.Array(Settled),
    afterRejected: StoredSnapshot,
    unchangedHistory: Replay,
    reopened: StoredSnapshot,
    reopenedSession: NativeSession,
    reopenedHistory: Replay,
    reopenedTerminal: TerminalReplay,
    foreignKeyViolations: Schema.Array(Schema.Unknown),
    secondPiRejected: Schema.Boolean,
    foreignKeyRejected: Schema.Boolean,
    continued: Schema.Array(Schema.String),
  }),
  fresh: Schema.Array(AgentAccount),
  reopened: Schema.Array(AgentAccount),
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

          return Schema.decodeUnknownSync(Schema.fromJsonString(Proof))(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 30_000);

describe("the Pi account", () => {
  test("a fresh database holds exactly one Pi account, and reopening it seeds no other", () => {
    expect(proof.fresh.map((account) => account.harnessId)).toEqual(["pi"]);
    expect(proof.reopened).toEqual(proof.fresh);
  });

  test("a legacy Mission of a removed engine continues on the Pi account in a fresh session, keeping its history and terminal Sessions", () => {
    const { seeded, initial } = proof.legacy;

    expect(initial.agentAccounts.map((account) => account.harnessId)).toEqual(["pi"]);

    const [pi] = initial.agentAccounts;

    expect(initial.machine.id).toBe(seeded.machineId);
    expect(initial.lastProjectId).toBe(seeded.projectId);
    expect(initial.lastMissionId).toBe(seeded.threadMissionId);
    expect(initial.disabledForgeHosts).toEqual([
      { provider: "github", hostname: "disabled.example.invalid" },
    ]);

    expect(initial.missions.find((mission) => mission.id === seeded.threadMissionId)).toMatchObject(
      {
        projectId: seeded.projectId,
        name: "Existing thread Mission",
        harnessId: "pi",
        agentAccountId: pi!.id,
        model: null,
        effort: null,
        mode: "checkout",
        layout: seeded.layout,
        workspaces: [
          {
            repositoryId: seeded.repositoryId,
            branch: "legacy/account",
            workspacePath: seeded.cwd,
          },
        ],
      },
    );

    expect(
      initial.missions.find((mission) => mission.id === seeded.terminalMissionId),
    ).toMatchObject({
      harnessId: null,
      agentAccountId: null,
      layout: seeded.layout,
    });

    expect(proof.legacy.nativeSession).toBeNull();
    expect(proof.legacy.history.events).toEqual(seeded.events);
    expect(proof.legacy.terminal.session).toMatchObject({
      id: seeded.terminalSessionId,
      missionId: seeded.terminalMissionId,
      executionId: seeded.executionId,
      repositoryId: seeded.repositoryId,
      status: "exited",
    });

    expect(proof.legacy.terminal.events).toEqual([
      {
        type: "data",
        sessionId: seeded.terminalSessionId,
        executionId: seeded.executionId,
        sequence: 1,
        data: "Historical terminal output.\r\n",
      },
    ]);

    expect(proof.legacy.continued).toEqual(["Continue on Pi"]);
  });

  test("ordinary Mission updates cannot reassign the account or turn a terminal Mission into a thread", () => {
    const { initial, afterUpdate } = proof.legacy;

    expect(afterUpdate.missions).toEqual(initial.missions);
  });

  test("a missing account or a terminal Mission rejects before reserving a run or changing history, and the schema refuses a second Pi account", () => {
    const legacy = proof.legacy;

    expect(legacy.reservations).toEqual(["rejected", "rejected"]);
    expect(legacy.afterRejected).toEqual(legacy.afterUpdate);
    expect(legacy.unchangedHistory).toEqual(legacy.history);
    expect(legacy.secondPiRejected).toBe(true);
    expect(legacy.foreignKeyRejected).toBe(true);
  });

  test("a second database open retains the account, Missions, history and terminal Sessions", () => {
    const legacy = proof.legacy;

    expect(legacy.reopened).toEqual(legacy.afterRejected);
    expect(legacy.reopenedSession).toBeNull();
    expect(legacy.reopenedHistory).toEqual(legacy.history);
    expect(legacy.reopenedTerminal).toEqual(legacy.terminal);
    expect(legacy.foreignKeyViolations).toEqual([]);
  });
});

describe("Claude profile directory cleanup", () => {
  const withDataDirectory = (use: (directory: string) => Promise<void>) =>
    runPromise(
      Effect.acquireUseRelease(
        attempt(() => mkdtemp(path.join(tmpdir(), "chef-claude-profile-cleanup-"))),
        (directory) => attempt(() => use(directory)),
        (directory) =>
          attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
      ),
    );

  const claudeProfile = async (root: string) => {
    const profile = path.join(root, randomUUID());

    await mkdir(path.join(profile, "projects"), { recursive: true });
    await writeFile(path.join(profile, ".credentials.json"), '{"claudeAiOauth":{}}');
    await writeFile(path.join(profile, "projects", "session.jsonl"), "{}\n");

    return profile;
  };

  const exists = (file: string) =>
    lstat(file).then(
      () => true,
      () => false,
    );

  test("removes every UUID-named profile directory and then the empty root, and a second run is a no-op", async () => {
    await withDataDirectory(async (directory) => {
      const data = path.join(directory, "data");
      const root = path.join(data, "agent-accounts");

      await claudeProfile(root);
      await claudeProfile(root);
      await writeFile(path.join(data, "chef.sqlite"), "kept");

      await removeClaudeProfileDirectories(data);

      expect(await exists(root)).toBe(false);
      expect(await readdir(data)).toEqual(["chef.sqlite"]);

      await removeClaudeProfileDirectories(data);

      expect(await readdir(data)).toEqual(["chef.sqlite"]);
    });
  });

  test("a missing root is a no-op", async () => {
    await withDataDirectory(async (directory) => {
      await removeClaudeProfileDirectories(directory);

      expect(await readdir(directory)).toEqual([]);
    });
  });

  test("keeps a symlinked UUID entry and its outside target, and a non-UUID entry, while removing the real profiles beside them", async () => {
    await withDataDirectory(async (directory) => {
      const data = path.join(directory, "data");
      const root = path.join(data, "agent-accounts");
      const outside = path.join(directory, "outside");
      const linked = path.join(root, randomUUID());
      const foreign = path.join(root, "not-a-profile");

      await mkdir(outside);
      await writeFile(path.join(outside, ".credentials.json"), "outside secret");
      const profile = await claudeProfile(root);
      await symlink(outside, linked, "dir");
      await mkdir(foreign);
      await writeFile(path.join(foreign, "notes.txt"), "user notes");

      await removeClaudeProfileDirectories(data);

      expect(await exists(profile)).toBe(false);
      expect((await lstat(linked)).isSymbolicLink()).toBe(true);
      expect(await readFile(path.join(outside, ".credentials.json"), "utf8")).toBe(
        "outside secret",
      );

      expect(await readFile(path.join(foreign, "notes.txt"), "utf8")).toBe("user notes");
      expect((await readdir(root)).toSorted()).toEqual(
        [path.basename(linked), "not-a-profile"].toSorted(),
      );
    });
  });

  test("leaves everything alone when the root itself is a symlink to an outside directory", async () => {
    await withDataDirectory(async (directory) => {
      const data = path.join(directory, "data");
      const outside = path.join(directory, "outside");
      const profile = await claudeProfile(outside);

      await mkdir(data);
      await symlink(outside, path.join(data, "agent-accounts"), "dir");

      await removeClaudeProfileDirectories(data);

      expect((await lstat(path.join(data, "agent-accounts"))).isSymbolicLink()).toBe(true);
      expect(await readFile(path.join(profile, ".credentials.json"), "utf8")).toBe(
        '{"claudeAiOauth":{}}',
      );
    });
  });

  test("the daemon removes the profile directories when it starts", async () => {
    await runNodeDaemonFixture("claude-profile-cleanup");
  }, 90_000);
});
