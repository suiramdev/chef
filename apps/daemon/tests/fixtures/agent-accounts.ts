import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type ThreadRunContext, type Database } from "@chef/database";
import {
  defaultMissionLayout,
  type AgentAccount,
  type ThreadEvent,
  type Mission,
} from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/errors";

type EventBody<T = ThreadEvent> = T extends unknown
  ? Omit<T, "missionId" | "runId" | "sequence" | "createdAt">
  : never;

const noContext: ThreadRunContext = {
  mentions: [],
  attachmentIds: [],
};

async function seedLegacy(filename: string, workspace: string) {
  await mkdir(path.dirname(filename), { recursive: true });
  await mkdir(workspace, { recursive: true });
  const gitEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );

  execFileSync("git", ["init", "-b", "legacy/account", workspace], { env: gitEnvironment });
  await writeFile(path.join(workspace, "README.md"), "Existing committed thread workspace.\n");

  execFileSync("git", ["-C", workspace, "add", "README.md"], { env: gitEnvironment });
  execFileSync(
    "git",
    [
      "-C",
      workspace,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-m",
      "Existing workspace",
    ],
    { env: gitEnvironment },
  );

  const machineId = randomUUID();
  const projectId = randomUUID();
  const repositoryId = randomUUID();
  const claudeMissionId = randomUUID();
  const terminalMissionId = randomUUID();
  const nativeSessionId = randomUUID();
  const terminalSessionId = randomUUID();
  const executionId = randomUUID();
  const runId = randomUUID();
  const userMessageId = randomUUID();
  const assistantMessageId = randomUUID();
  const marker = `OLD-${randomUUID()}`;
  const historyPrompt = `Remember marker: ${marker}`;
  const historyReply = `Native stored marker: ${marker}`;
  const bodies: EventBody[] = [
    { type: "message-start", messageId: userMessageId, role: "user" },
    { type: "message-delta", messageId: userMessageId, text: historyPrompt },
    { type: "message-start", messageId: assistantMessageId, role: "assistant" },
    { type: "message-delta", messageId: assistantMessageId, text: historyReply },
    { type: "run-status", status: "completed", message: null },
  ];

  const events: ThreadEvent[] = bodies.map((event, index) => ({
    ...event,
    missionId: claudeMissionId,
    runId,
    sequence: index + 1,
    createdAt: "2026-10-06T12:00:00.000Z",
  }));

  await runPromise(
    Effect.acquireUseRelease(
      Effect.sync(() => new Sqlite(filename)),
      (db) =>
        Effect.sync(() => {
          db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE machine (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), id TEXT NOT NULL);
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE repositories (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL,
        repository_path TEXT NOT NULL, git_directory TEXT NOT NULL, remote_url TEXT, provider TEXT,
        owner TEXT, avatar_url TEXT, UNIQUE(project_id, git_directory)
      );
      CREATE UNIQUE INDEX repositories_project_identity ON repositories(project_id, id);
      CREATE TABLE threads (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('worktree', 'checkout')), harness_id TEXT,
        harness_session_id TEXT, harness_session_cwd TEXT, layout_json TEXT NOT NULL,
        UNIQUE(id, project_id)
      );
      CREATE TABLE thread_workspaces (
        thread_id TEXT NOT NULL, project_id TEXT NOT NULL, repository_id TEXT NOT NULL,
        branch TEXT, workspace_path TEXT NOT NULL, PRIMARY KEY(thread_id, repository_id),
        FOREIGN KEY(thread_id, project_id) REFERENCES threads(id, project_id),
        FOREIGN KEY(project_id, repository_id) REFERENCES repositories(project_id, id)
      );
      CREATE TABLE conversation_runs (
        id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id), status TEXT NOT NULL,
        parent_run_id TEXT REFERENCES conversation_runs(id)
      );
      CREATE UNIQUE INDEX conversation_active_run ON conversation_runs(thread_id)
        WHERE parent_run_id IS NULL AND status IN ('preparing', 'running', 'awaiting-approval');
      CREATE TABLE conversation_events (
        thread_id TEXT NOT NULL REFERENCES threads(id), run_id TEXT NOT NULL REFERENCES conversation_runs(id),
        sequence INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY(thread_id, sequence)
      );
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id), kind TEXT NOT NULL CHECK(kind = 'terminal'),
        execution_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('running', 'exited', 'interrupted')),
        exit_code INTEGER, repository_id TEXT REFERENCES repositories(id)
      );
      CREATE TABLE terminal_events (
        session_id TEXT NOT NULL REFERENCES sessions(id), sequence INTEGER NOT NULL, event TEXT NOT NULL,
        PRIMARY KEY(session_id, sequence)
      );
      CREATE TABLE diff_sessions (
        id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, project_id TEXT NOT NULL, repository_id TEXT NOT NULL,
        path TEXT, staged INTEGER NOT NULL DEFAULT 0, UNIQUE(thread_id, repository_id),
        FOREIGN KEY(thread_id, project_id) REFERENCES threads(id, project_id),
        FOREIGN KEY(project_id, repository_id) REFERENCES repositories(project_id, id)
      );
      CREATE TABLE navigation (
        singleton INTEGER PRIMARY KEY CHECK(singleton = 1), project_id TEXT REFERENCES projects(id),
        thread_id TEXT REFERENCES threads(id)
      );
      CREATE TABLE disabled_forge_hosts (provider TEXT NOT NULL, hostname TEXT NOT NULL, PRIMARY KEY(provider, hostname));
      PRAGMA user_version = 1;
    `);

          db.prepare("INSERT INTO machine VALUES (1, ?)").run(machineId);
          db.prepare("INSERT INTO projects VALUES (?, ?)").run(
            projectId,
            "Existing native Project",
          );

          db.prepare("INSERT INTO repositories VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)").run(
            repositoryId,
            projectId,
            "Existing repository",
            workspace,
            path.join(workspace, ".git"),
          );

          db.prepare("INSERT INTO threads VALUES (?, ?, ?, 'checkout', 'claude', ?, ?, ?)").run(
            claudeMissionId,
            projectId,
            "Existing Claude Mission",
            nativeSessionId,
            workspace,
            JSON.stringify(defaultMissionLayout),
          );

          db.prepare("INSERT INTO threads VALUES (?, ?, ?, 'checkout', NULL, NULL, NULL, ?)").run(
            terminalMissionId,
            projectId,
            "Existing terminal Mission",
            JSON.stringify(defaultMissionLayout),
          );

          const addWorkspace = db.prepare("INSERT INTO thread_workspaces VALUES (?, ?, ?, ?, ?)");
          addWorkspace.run(claudeMissionId, projectId, repositoryId, "legacy/account", workspace);
          addWorkspace.run(terminalMissionId, projectId, repositoryId, "legacy/account", workspace);
          db.prepare("INSERT INTO conversation_runs VALUES (?, ?, 'completed', NULL)").run(
            runId,
            claudeMissionId,
          );

          const addEvent = db.prepare("INSERT INTO conversation_events VALUES (?, ?, ?, ?)");

          for (const event of events)
            addEvent.run(claudeMissionId, runId, event.sequence, JSON.stringify(event));

          db.prepare("INSERT INTO sessions VALUES (?, ?, 'terminal', ?, 'exited', 0, ?)").run(
            terminalSessionId,
            terminalMissionId,
            executionId,
            repositoryId,
          );

          db.prepare("INSERT INTO terminal_events VALUES (?, 1, ?)").run(
            terminalSessionId,
            JSON.stringify({
              type: "data",
              sessionId: terminalSessionId,
              executionId,
              sequence: 1,
              data: "Historical terminal output.\r\n",
            }),
          );

          db.prepare("INSERT INTO navigation VALUES (1, ?, ?)").run(projectId, claudeMissionId);
          db.prepare(
            "INSERT INTO disabled_forge_hosts VALUES ('github', 'disabled.example.invalid')",
          ).run();
        }),
      (db) => Effect.sync(() => db.close()),
    ),
  );

  return {
    machineId,
    projectId,
    repositoryId,
    claudeMissionId,
    terminalMissionId,
    nativeSessionId,
    terminalSessionId,
    executionId,
    cwd: workspace,
    marker,
    historyPrompt,
    historyReply,
    events,
    layout: defaultMissionLayout,
  };
}

function constraintRejected(operation: () => void, code: string): boolean {
  return Effect.runSync(
    Effect.try({ try: operation, catch: (cause) => cause }).pipe(
      Effect.match({
        onFailure: (cause) => {
          if (!(cause instanceof Sqlite.SqliteError) || cause.code !== code) throw cause;
          return true;
        },
        onSuccess: () => false,
      }),
    ),
  );
}

async function migrationProof() {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-native-account-migration-"))),
      (directory) =>
        attempt(async () => {
          const filename = path.join(directory, "chef.sqlite");
          const seeded = await seedLegacy(filename, path.join(directory, "workspace"));
          const before = await runPromise(
            Effect.acquireUseRelease(
              attempt(() => openDatabase(filename)),
              (database) =>
                attempt(async () => {
                  const initial = await database.snapshot();
                  const nativeSession = await database.threadSession(seeded.claudeMissionId);
                  const history = await database.threadReplay(seeded.claudeMissionId, 0);
                  const terminal = await database.terminalReplay(seeded.terminalSessionId, 0);
                  const original = initial.missions.find(
                    (mission) => mission.id === seeded.claudeMissionId,
                  );

                  const terminalMission = initial.missions.find(
                    (mission) => mission.id === seeded.terminalMissionId,
                  );

                  const codex = initial.agentAccounts.find(
                    (account) => account.harnessId === "codex",
                  );

                  if (!original || !terminalMission || !codex)
                    throw new Error("Expected migrated fixture identities");

                  await database.updateMission({
                    ...original,
                    name: "Renamed native Mission",
                    harnessId: "codex",
                    agentAccountId: codex.id,
                  });

                  await database.updateMission({
                    ...terminalMission,
                    harnessId: "claude",
                    agentAccountId: original.agentAccountId,
                  });

                  const afterUpdate = await database.snapshot();
                  const reservations = await Promise.allSettled([
                    database.beginThreadRun(
                      { ...original, id: randomUUID(), agentAccountId: randomUUID() },
                      randomUUID(),
                      "Missing account must not start",
                      true,
                      noContext,
                    ),
                    database.beginThreadRun(
                      { ...original, id: randomUUID(), agentAccountId: codex.id },
                      randomUUID(),
                      "Wrong harness must not start",
                      true,
                      noContext,
                    ),
                    database.beginThreadRun(
                      { ...original, harnessId: "codex", agentAccountId: codex.id },
                      randomUUID(),
                      "Existing ownership must not change",
                      false,
                      noContext,
                    ),
                  ]);

                  const afterRejected = await database.snapshot();
                  const unchangedHistory = await database.threadReplay(seeded.claudeMissionId, 0);

                  return {
                    initial,
                    nativeSession,
                    history,
                    terminal,
                    afterUpdate,
                    reservations: reservations.map((result) => result.status),
                    afterRejected,
                    unchangedHistory,
                  };
                }),
              (database) => attempt(() => database.close()).pipe(Effect.orDie),
            ),
          );

          const after = await runPromise(
            Effect.acquireUseRelease(
              attempt(() => openDatabase(filename)),
              (database) =>
                attempt(async () => {
                  const reopened = await database.snapshot();
                  const reopenedSession = await database.threadSession(seeded.claudeMissionId);
                  const reopenedHistory = await database.threadReplay(seeded.claudeMissionId, 0);

                  const constraints = Effect.runSync(
                    Effect.acquireUseRelease(
                      Effect.sync(() => new Sqlite(filename)),
                      (raw) =>
                        Effect.sync(() => {
                          raw.pragma("foreign_keys = ON");
                          const userVersion = raw.pragma("user_version", { simple: true });
                          const duplicateDefaultRejected = constraintRejected(
                            () =>
                              raw
                                .prepare(
                                  "INSERT INTO agent_accounts (id, harness_id, name, config_directory) VALUES (?, 'claude', 'Duplicate native default', NULL)",
                                )
                                .run(randomUUID()),
                            "SQLITE_CONSTRAINT_UNIQUE",
                          );

                          const foreignKeyRejected = constraintRejected(
                            () =>
                              raw
                                .prepare("UPDATE missions SET agent_account_id = ? WHERE id = ?")
                                .run(randomUUID(), seeded.claudeMissionId),
                            "SQLITE_CONSTRAINT_FOREIGNKEY",
                          );

                          return { userVersion, duplicateDefaultRejected, foreignKeyRejected };
                        }),
                      (raw) => Effect.sync(() => raw.close()),
                    ),
                  );

                  return { reopened, reopenedSession, reopenedHistory, ...constraints };
                }),
              (database) => attempt(() => database.close()).pipe(Effect.orDie),
            ),
          );

          return { seeded, ...before, ...after };
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}

async function accountCrudProof() {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-account-crud-"))),
      (directory) =>
        attempt(async () => {
          const filename = path.join(directory, "chef.sqlite");
          const seeded = await seedLegacy(filename, path.join(directory, "workspace"));
          const profile: AgentAccount = {
            id: randomUUID(),
            harnessId: "claude",
            name: "  Work profile  ",
            configDirectory: path.join(directory, "profiles", randomUUID()),
            enabled: true,
          };

          const unused: AgentAccount = {
            id: randomUUID(),
            harnessId: "claude",
            name: "Unused profile",
            configDirectory: path.join(directory, "profiles", randomUUID()),
            enabled: true,
          };

          const profileFile = path.join(unused.configDirectory!, "profile-state.json");
          const profileContents = `Private fixture state ${randomUUID()}\n`;
          await mkdir(unused.configDirectory!, { recursive: true });
          await writeFile(profileFile, profileContents);

          const before = await runPromise(
            Effect.acquireUseRelease(
              attempt(() => openDatabase(filename)),
              (database) =>
                attempt(async () => {
                  const initial = await database.snapshot();
                  const claude = initial.agentAccounts.find(
                    (account) => account.harnessId === "claude",
                  );

                  const codex = initial.agentAccounts.find(
                    (account) => account.harnessId === "codex",
                  );

                  if (!claude || !codex) throw new Error("Expected native default accounts");

                  const sameName: AgentAccount = {
                    id: randomUUID(),
                    harnessId: "claude",
                    name: codex.name,
                    configDirectory: path.join(directory, "profiles", randomUUID()),
                    enabled: true,
                  };

                  const nativeSession = await database.threadSession(seeded.claudeMissionId);
                  const history = await database.threadReplay(seeded.claudeMissionId, 0);
                  const terminal = await database.terminalReplay(seeded.terminalSessionId, 0);
                  const creations = [
                    await database.createAgentAccount(profile),
                    await database.createAgentAccount(unused),
                    await database.createAgentAccount(sameName),
                  ];

                  const created = await database.snapshot();
                  const renames = [
                    await database.renameAgentAccount(claude.id, "  Personal Claude  "),
                    await database.renameAgentAccount(codex.id, "  Personal Codex  "),
                    await database.renameAgentAccount(profile.id, "  Renamed work profile  "),
                  ];

                  const renamed = await database.snapshot();
                  const associatedMission: Mission = {
                    id: randomUUID(),
                    projectId: seeded.projectId,
                    name: "Persistent profile thread",
                    mode: "checkout",
                    harnessId: "claude",
                    agentAccountId: profile.id,
                    model: null,
                    effort: null,
                    fastMode: false,
                    approvalMode: "ask",
                    planMode: false,
                    workspaces: [],
                    layout: defaultMissionLayout,
                    lastActivityAt: new Date().toISOString(),
                    lastReadAt: null,
                    archivedAt: null,
                  };

                  const associatedRunId = randomUUID();
                  await database.beginThreadRun(
                    associatedMission,
                    associatedRunId,
                    "Persist this profile association",
                    true,
                    noContext,
                  );

                  const activeRemoval = await database.removeAgentAccount(profile.id);
                  await database.setThreadSession(associatedMission.id, randomUUID(), seeded.cwd);

                  await database.appendThreadEvent({
                    type: "run-status",
                    missionId: associatedMission.id,
                    runId: associatedRunId,
                    status: "completed",
                    message: null,
                  });

                  const beforeGuards = await database.snapshot();
                  const associatedSession = await database.threadSession(associatedMission.id);
                  const associatedHistory = await database.threadReplay(associatedMission.id, 0);

                  const guards = {
                    duplicateCreate: await database.createAgentAccount({
                      ...profile,
                      id: randomUUID(),
                      name: "  Renamed work profile  ",
                    }),
                    duplicateDefaultName: await database.createAgentAccount({
                      ...profile,
                      id: randomUUID(),
                      name: "  Personal Claude  ",
                    }),
                    duplicateRename: await database.renameAgentAccount(
                      unused.id,
                      "  Renamed work profile  ",
                    ),
                    duplicateDefaultRename: await database.renameAgentAccount(
                      claude.id,
                      "Renamed work profile",
                    ),
                    unknownRename: await database.renameAgentAccount(randomUUID(), "Unknown"),
                    sameRename: await database.renameAgentAccount(
                      profile.id,
                      "  Renamed work profile  ",
                    ),
                    defaultRemovals: [
                      await database.removeAgentAccount(claude.id),
                      await database.removeAgentAccount(codex.id),
                    ],
                    unknownRemoval: await database.removeAgentAccount(randomUUID()),
                    activeRemoval,
                    completedRemoval: await database.removeAgentAccount(profile.id),
                  };

                  const validations = [
                    {
                      operation: "create-native-default",
                      run: () =>
                        database.createAgentAccount({
                          ...profile,
                          id: randomUUID(),
                          configDirectory: null,
                        }),
                    },
                    {
                      operation: "create-codex-profile",
                      run: () =>
                        database.createAgentAccount({
                          ...profile,
                          id: randomUUID(),
                          harnessId: "codex",
                        }),
                    },
                    {
                      operation: "create-blank-name",
                      run: () =>
                        database.createAgentAccount({ ...profile, id: randomUUID(), name: "   " }),
                    },
                    {
                      operation: "create-long-name",
                      run: () =>
                        database.createAgentAccount({
                          ...profile,
                          id: randomUUID(),
                          name: "x".repeat(65),
                        }),
                    },
                    {
                      operation: "create-invalid-id",
                      run: () =>
                        database.createAgentAccount({
                          ...profile,
                          id: "not-a-uuid",
                          name: "Invalid identity",
                        }),
                    },
                    {
                      operation: "rename-blank-name",
                      run: () => database.renameAgentAccount(profile.id, "   "),
                    },
                    {
                      operation: "rename-long-name",
                      run: () => database.renameAgentAccount(profile.id, "x".repeat(65)),
                    },
                  ];

                  const validationFailures = await Promise.all(
                    validations.map(async ({ operation, run }) => {
                      const result = (await Promise.allSettled([run()]))[0]!;

                      return {
                        operation,
                        status: result.status,
                      };
                    }),
                  );

                  const [storageFailure] = await Promise.allSettled([
                    database.createAgentAccount({ ...profile, name: "Duplicate identity" }),
                  ]);

                  const afterGuards = await database.snapshot();
                  const unusedRemoval = await database.removeAgentAccount(unused.id);
                  const removedFileContents = await readFile(profileFile, "utf8");
                  const afterRemoval = await database.snapshot();
                  const races = [];

                  for (const order of ["reservation-first", "removal-first"] as const) {
                    const account: AgentAccount = {
                      id: randomUUID(),
                      harnessId: "claude",
                      name: order,
                      configDirectory: path.join(directory, "profiles", randomUUID()),
                      enabled: true,
                    };

                    await database.createAgentAccount(account);
                    const mission: Mission = {
                      ...associatedMission,
                      id: randomUUID(),
                      name: order,
                      agentAccountId: account.id,
                    };

                    const runId = randomUUID();
                    let reservation: PromiseSettledResult<ReadonlyArray<ThreadEvent>>;
                    let removal: PromiseSettledResult<boolean>;

                    if (order === "reservation-first")
                      [reservation, removal] = await Promise.allSettled([
                        database.beginThreadRun(mission, runId, order, true, noContext),
                        database.removeAgentAccount(account.id),
                      ]);
                    else
                      [removal, reservation] = await Promise.allSettled([
                        database.removeAgentAccount(account.id),
                        database.beginThreadRun(mission, runId, order, true, noContext),
                      ]);

                    if (removal.status === "rejected") throw removal.reason;
                    if (reservation.status === "fulfilled")
                      await database.appendThreadEvent({
                        type: "run-status",
                        missionId: mission.id,
                        runId,
                        status: "completed",
                        message: null,
                      });

                    const snapshot = await database.snapshot();
                    const [replay] = await Promise.allSettled([
                      database.threadReplay(mission.id, 0),
                    ]);

                    races.push({
                      order,
                      account,
                      mission,
                      reservation: reservation.status,
                      removed: removal.value,
                      accountPresent: snapshot.agentAccounts.some((item) => item.id === account.id),
                      storedMission:
                        snapshot.missions.find((item) => item.id === mission.id) ?? null,
                      replay: replay!.status,
                      history: replay!.status === "fulfilled" ? replay!.value : null,
                    });
                  }

                  return {
                    initial,
                    nativeSession,
                    history,
                    terminal,
                    profile,
                    unused,
                    sameName,
                    creations,
                    created,
                    renames,
                    renamed,
                    associatedMission,
                    associatedSession,
                    associatedHistory,
                    beforeGuards,
                    guards,
                    validationFailures,
                    storageFailure: storageFailure!.status,
                    afterGuards,
                    unusedRemoval,
                    profileContents,
                    removedFileContents,
                    afterRemoval,
                    races,
                    final: await database.snapshot(),
                    unchangedNativeSession: await database.threadSession(seeded.claudeMissionId),
                    unchangedHistory: await database.threadReplay(seeded.claudeMissionId, 0),
                    unchangedTerminal: await database.terminalReplay(seeded.terminalSessionId, 0),
                    unchangedAssociatedSession: await database.threadSession(associatedMission.id),
                    unchangedAssociatedHistory: await database.threadReplay(
                      associatedMission.id,
                      0,
                    ),
                  };
                }),
              (database) => attempt(() => database.close()).pipe(Effect.orDie),
            ),
          );

          const after = await runPromise(
            Effect.acquireUseRelease(
              attempt(() => openDatabase(filename)),
              (database) =>
                attempt(async () => {
                  const integrity = Effect.runSync(
                    Effect.acquireUseRelease(
                      Effect.sync(() => new Sqlite(filename)),
                      (raw) =>
                        Effect.sync(() => ({
                          userVersion: raw.pragma("user_version", { simple: true }),
                          foreignKeyViolations: raw.pragma("foreign_key_check"),
                        })),
                      (raw) => Effect.sync(() => raw.close()),
                    ),
                  );

                  return {
                    reopened: await database.snapshot(),
                    reopenedNativeSession: await database.threadSession(seeded.claudeMissionId),
                    reopenedHistory: await database.threadReplay(seeded.claudeMissionId, 0),
                    reopenedTerminal: await database.terminalReplay(seeded.terminalSessionId, 0),
                    reopenedAssociatedSession: await database.threadSession(
                      before.associatedMission.id,
                    ),
                    reopenedAssociatedHistory: await database.threadReplay(
                      before.associatedMission.id,
                      0,
                    ),
                    reopenedFileContents: await readFile(profileFile, "utf8"),
                    ...integrity,
                  };
                }),
              (database) => attempt(() => database.close()).pipe(Effect.orDie),
            ),
          );

          return { ...before, ...after };
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}

async function activationProof() {
  const directory = await mkdtemp(path.join(tmpdir(), "chef-account-activation-"));
  const filename = path.join(directory, "chef.sqlite");
  let database: Database | undefined;

  await runPromise(
    attempt(async () => {
      const seeded = await seedLegacy(filename, path.join(directory, "workspace"));
      database = await openDatabase(filename);
      const profile: AgentAccount = {
        id: randomUUID(),
        harnessId: "claude",
        name: "Migrated private identity",
        configDirectory: path.join(directory, "private-profile"),
        enabled: true,
      };

      await mkdir(profile.configDirectory!);
      const credentials = path.join(profile.configDirectory!, "native-credentials.json");
      const secret = `Owned native credential ${randomUUID()}`;
      await writeFile(credentials, secret);
      await database.createAgentAccount(profile);
      const legacy = await database.snapshot();
      const legacySession = await database.threadSession(seeded.claudeMissionId);
      const legacyHistory = await database.threadReplay(seeded.claudeMissionId, 0);
      const legacyTerminal = await database.terminalReplay(seeded.terminalSessionId, 0);
      await database.close();
      database = undefined;

      Effect.runSync(
        Effect.acquireUseRelease(
          Effect.sync(() => new Sqlite(filename)),
          (raw) =>
            Effect.sync(() => {
              raw.exec("ALTER TABLE agent_accounts DROP COLUMN enabled; PRAGMA user_version = 2");
            }),
          (raw) => Effect.sync(() => raw.close()),
        ),
      );

      database = await openDatabase(filename);
      assert.deepEqual(await database.snapshot(), legacy, "v2 migration preserves all identities");
      const mission: Mission = {
        id: randomUUID(),
        projectId: seeded.projectId,
        name: "Activation reservation",
        mode: "checkout",
        harnessId: "claude",
        agentAccountId: profile.id,
        model: null,
        effort: null,
        fastMode: false,
        approvalMode: "ask",
        planMode: false,
        workspaces: [],
        layout: defaultMissionLayout,
        lastActivityAt: new Date().toISOString(),
        lastReadAt: null,
        archivedAt: null,
      };

      const runId = randomUUID();
      await database.beginThreadRun(mission, runId, "Migrated account can run", true, noContext);

      await database.appendThreadEvent({
        missionId: mission.id,
        runId,
        type: "run-status",
        status: "running",
        message: null,
      });

      const accepted = await database.threadReplay(mission.id, 0);
      assert.equal(await database.setAgentAccountEnabled(profile.id, false), true);
      assert.deepEqual(await database.threadReplay(mission.id, 0), accepted);
      const childId = randomUUID();
      await database.beginChildRun(mission.id, runId, childId, "Accepted parent's child", []);
      await database.appendThreadEvent({
        missionId: mission.id,
        runId: childId,
        type: "run-status",
        status: "completed",
        message: null,
      });

      await database.appendThreadEvent({
        missionId: mission.id,
        runId,
        type: "run-status",
        status: "completed",
        message: null,
      });

      const disabled = await database.snapshot();
      const completed = await database.threadReplay(mission.id, 0);

      for (const create of [true, false]) {
        await assert.rejects(
          database.beginThreadRun(
            create ? { ...mission, id: randomUUID() } : mission,
            randomUUID(),
            "Disabled account must not write a message",
            create,
            noContext,
          ),
          /disabled/i,
        );

        assert.deepEqual(await database.snapshot(), disabled);
        assert.deepEqual(await database.threadReplay(mission.id, 0), completed);
      }

      assert.equal(await database.setAgentAccountEnabled(randomUUID(), false), false);
      assert.deepEqual(await database.snapshot(), disabled);
      assert.deepEqual(await database.threadSession(seeded.claudeMissionId), legacySession);
      assert.deepEqual(await database.threadReplay(seeded.claudeMissionId, 0), legacyHistory);
      assert.deepEqual(await database.terminalReplay(seeded.terminalSessionId, 0), legacyTerminal);
      assert.equal(await readFile(credentials, "utf8"), secret);
      await database.close();
      database = await openDatabase(filename);
      assert.deepEqual(
        await database.snapshot(),
        disabled,
        "disabled account survives database reopen",
      );

      await assert.rejects(
        database.beginThreadRun(mission, randomUUID(), "Still disabled", false, noContext),
        /disabled/i,
      );

      await database.setAgentAccountEnabled(profile.id, true);
      const followup = await database.beginThreadRun(
        mission,
        randomUUID(),
        "Recovered original account",
        false,
        noContext,
      );

      assert.equal(
        followup.find((event) => event.type === "message-delta")?.text,
        "Recovered original account",
      );

      assert.equal(
        (await database.snapshot()).missions.find((item) => item.id === mission.id)?.agentAccountId,
        profile.id,
      );

      assert.equal(await readFile(credentials, "utf8"), secret);

      for (const account of legacy.agentAccounts.filter(
        (value) => value.configDirectory === null,
      )) {
        const restored = {
          ...mission,
          id: randomUUID(),
          harnessId: account.harnessId,
          agentAccountId: account.id,
        };

        const events = await database.beginThreadRun(
          restored,
          randomUUID(),
          "Migrated native identity still accepts Runs",
          true,
          noContext,
        );

        assert.equal(
          events.find((event) => event.type === "message-delta")?.text,
          "Migrated native identity still accepts Runs",
        );
      }
    }).pipe(
      Effect.ensuring(
        attempt(async () => {
          if (database) await database.close();
          await rm(directory, { recursive: true, force: true });
        }).pipe(Effect.orDie),
      ),
    ),
  );
}

if (process.argv[2] === "--seed") {
  const filename = process.argv[3];
  const workspace = process.argv[4];

  if (!filename || !workspace)
    throw new Error("--seed requires a SQLite filename and workspace path");

  console.log(JSON.stringify(await seedLegacy(filename, workspace)));
} else if (process.argv[2] === "--activation") {
  await activationProof();
} else {
  console.log(JSON.stringify({ ...(await migrationProof()), crud: await accountCrudProof() }));
}
