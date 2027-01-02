import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type ThreadRunContext, type Database } from "@chef/database";
import type { ThreadEvent, Mission } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion31 } from "./version-31";

// SAFETY: the layout older Chef versions stored with each Mission; only seeded legacy databases carry it.
const legacyLayout =
  '{"rootId":"thread","panes":[{"id":"thread","kind":"thread","repositoryId":null,"sessionId":null}],"groups":[{"id":"thread","tabIds":["thread"],"activeTabId":"thread"}],"splits":[]}';

type EventBody<T = ThreadEvent> = T extends unknown
  ? Omit<T, "missionId" | "runId" | "sequence" | "createdAt">
  : never;

const noContext: ThreadRunContext = {
  mentions: [],
  attachmentIds: [],
};

// SAFETY: a version 1 database predates accounts; its thread Mission ran on an engine Chef no longer ships.
const removedHarness = "codex";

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
  const threadMissionId = randomUUID();
  const terminalMissionId = randomUUID();
  const nativeSessionId = randomUUID();
  const terminalSessionId = randomUUID();
  const executionId = randomUUID();
  const runId = randomUUID();
  const userMessageId = randomUUID();
  const assistantMessageId = randomUUID();
  const marker = `OLD-${randomUUID()}`;
  const bodies: EventBody[] = [
    { type: "message-start", messageId: userMessageId, role: "user" },
    { type: "message-delta", messageId: userMessageId, text: `Remember marker: ${marker}` },
    { type: "message-start", messageId: assistantMessageId, role: "assistant" },
    { type: "message-delta", messageId: assistantMessageId, text: `Stored marker: ${marker}` },
    { type: "run-status", status: "completed", message: null },
  ];

  const events: ThreadEvent[] = bodies.map((event, index) => ({
    ...event,
    missionId: threadMissionId,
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

          db.prepare("INSERT INTO threads VALUES (?, ?, ?, 'checkout', ?, ?, ?, ?)").run(
            threadMissionId,
            projectId,
            "Existing thread Mission",
            removedHarness,
            nativeSessionId,
            workspace,
            legacyLayout,
          );

          db.prepare("INSERT INTO threads VALUES (?, ?, ?, 'checkout', NULL, NULL, NULL, ?)").run(
            terminalMissionId,
            projectId,
            "Existing terminal Mission",
            legacyLayout,
          );

          const addWorkspace = db.prepare("INSERT INTO thread_workspaces VALUES (?, ?, ?, ?, ?)");
          addWorkspace.run(threadMissionId, projectId, repositoryId, "legacy/account", workspace);

          addWorkspace.run(terminalMissionId, projectId, repositoryId, "legacy/account", workspace);
          db.prepare("INSERT INTO conversation_runs VALUES (?, ?, 'completed', NULL)").run(
            runId,
            threadMissionId,
          );

          const addEvent = db.prepare("INSERT INTO conversation_events VALUES (?, ?, ?, ?)");

          for (const event of events)
            addEvent.run(threadMissionId, runId, event.sequence, JSON.stringify(event));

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

          db.prepare("INSERT INTO navigation VALUES (1, ?, ?)").run(projectId, threadMissionId);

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
    threadMissionId,
    terminalMissionId,
    terminalSessionId,
    executionId,
    cwd: workspace,
    events,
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

const withDatabase = <A>(filename: string, use: (database: Database) => Promise<A>) =>
  runPromise(
    Effect.acquireUseRelease(
      attempt(() => openDatabase(filename)),
      (database) => attempt(() => use(database)),
      (database) => attempt(() => database.close()).pipe(Effect.orDie),
    ),
  );

async function legacyProof(directory: string) {
  const filename = path.join(directory, "legacy.sqlite");
  const seeded = await seedLegacy(filename, path.join(directory, "workspace"));
  const before = await withDatabase(filename, async (database) => {
    const initial = await database.snapshot();
    const nativeSession = await database.threadSession(seeded.threadMissionId);
    const history = await database.threadReplay(seeded.threadMissionId, 0);
    const terminal = await database.terminalReplay(seeded.terminalSessionId, 0);
    const original = initial.missions.find((mission) => mission.id === seeded.threadMissionId);
    const terminalMission = initial.missions.find(
      (mission) => mission.id === seeded.terminalMissionId,
    );

    const pi = initial.agentAccounts.find((account) => account.harnessId === "chef");

    if (!original || !terminalMission || !pi)
      throw new Error("Expected migrated fixture identities");

    await database.updateMission({
      ...original,
      name: "Renamed native Mission",
      agentAccountId: randomUUID(),
    });

    await database.updateMission({ ...terminalMission, harnessId: "chef", agentAccountId: pi.id });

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
        { ...terminalMission, harnessId: "chef", agentAccountId: pi.id },
        randomUUID(),
        "A terminal Mission must not become a thread",
        false,
        noContext,
      ),
    ]);

    const afterRejected = await database.snapshot();
    const unchangedHistory = await database.threadReplay(seeded.threadMissionId, 0);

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
  });

  const after = await withDatabase(filename, async (database) => {
    const reopened = await database.snapshot();
    const reopenedSession = await database.threadSession(seeded.threadMissionId);
    const reopenedHistory = await database.threadReplay(seeded.threadMissionId, 0);
    const reopenedTerminal = await database.terminalReplay(seeded.terminalSessionId, 0);
    const constraints = Effect.runSync(
      Effect.acquireUseRelease(
        Effect.sync(() => new Sqlite(filename)),
        (raw) =>
          Effect.sync(() => {
            raw.pragma("foreign_keys = ON");

            return {
              foreignKeyViolations: raw.pragma("foreign_key_check"),
              secondPiRejected: constraintRejected(
                () =>
                  raw
                    .prepare(
                      "INSERT INTO agent_accounts (id, harness_id, name) VALUES (?, 'chef', 'Second Chef')",
                    )
                    .run(randomUUID()),
                "SQLITE_CONSTRAINT_UNIQUE",
              ),
              foreignKeyRejected: constraintRejected(
                () =>
                  raw
                    .prepare("UPDATE missions SET agent_account_id = ? WHERE id = ?")
                    .run(randomUUID(), seeded.threadMissionId),
                "SQLITE_CONSTRAINT_FOREIGNKEY",
              ),
            };
          }),
        (raw) => Effect.sync(() => raw.close()),
      ),
    );

    const migrated = reopened.missions.find((mission) => mission.id === seeded.threadMissionId);

    if (!migrated) throw new Error("Expected the migrated Mission after reopening");

    const continued = await database.beginThreadRun(
      migrated,
      randomUUID(),
      "Continue on Pi",
      false,
      noContext,
    );

    return {
      reopened,
      reopenedSession,
      reopenedHistory,
      reopenedTerminal,
      ...constraints,
      continued: continued.flatMap((event) => (event.type === "message-delta" ? [event.text] : [])),
    };
  });

  return { seeded, ...before, ...after };
}

async function freshProof(directory: string) {
  const filename = path.join(directory, "fresh.sqlite");
  const fresh = await withDatabase(filename, (database) => database.snapshot());
  const reopened = await withDatabase(filename, (database) => database.snapshot());

  return { fresh: fresh.agentAccounts, reopened: reopened.agentAccounts };
}

async function activationProof() {
  const directory = await mkdtemp(path.join(tmpdir(), "chef-account-activation-"));
  const filename = path.join(directory, "chef.sqlite");
  let database: Database | undefined;

  await runPromise(
    attempt(async () => {
      const seeded = await seedLegacy(filename, path.join(directory, "workspace"));
      database = await openDatabase(filename);
      const legacy = await database.snapshot();
      const pi = legacy.agentAccounts.find((account) => account.harnessId === "chef");

      assert.ok(pi, "the migration seeds the Pi account");
      const legacyHistory = await database.threadReplay(seeded.threadMissionId, 0);
      const legacyTerminal = await database.terminalReplay(seeded.terminalSessionId, 0);
      await database.close();
      database = undefined;

      // SAFETY: rewinds to the version 2 shape; migrations 6 to 13 read `config_directory` and its partial index, so the rewind restores both, and the schema setup adds `enabled` back until version 14 drops it again.
      Effect.runSync(
        Effect.acquireUseRelease(
          Effect.sync(() => new Sqlite(filename)),
          (raw) =>
            Effect.sync(() => {
              restoreVersion31(raw);
              raw.exec(`
                ALTER TABLE agent_accounts ADD COLUMN config_directory TEXT;
                DROP INDEX agent_accounts_default;
                CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id)
                  WHERE config_directory IS NULL;
                PRAGMA user_version = 2;
              `);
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
        harnessId: "chef",
        agentAccountId: pi.id,
        model: null,
        effort: null,
        approvalMode: "ask",
        workspaces: [],
        lastActivityAt: new Date().toISOString(),
        lastReadAt: null,
        archivedAt: null,
        parentMissionId: null,
        ownerBotId: null,
        startedFrom: null,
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

      const completed = await database.snapshot();
      const completedHistory = await database.threadReplay(mission.id, 0);

      assert.deepEqual(await database.threadReplay(seeded.threadMissionId, 0), legacyHistory);

      assert.deepEqual(await database.terminalReplay(seeded.terminalSessionId, 0), legacyTerminal);
      await database.close();
      database = await openDatabase(filename);
      assert.deepEqual(await database.snapshot(), completed, "account survives database reopen");
      assert.deepEqual(await database.threadReplay(mission.id, 0), completedHistory);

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
        pi.id,
      );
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

if (process.argv[2] === "--activation") await activationProof();
else
  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-account-proof-"))),
      (directory) =>
        attempt(async () => {
          const legacy = await legacyProof(directory);

          console.log(JSON.stringify({ legacy, ...(await freshProof(directory)) }));
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
