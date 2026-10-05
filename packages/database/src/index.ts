import { randomUUID } from "node:crypto";

import {
  ForgeHost,
  Machine,
  Project,
  ProjectId,
  Repository,
  RepositoryLocation,
  Session,
  TerminalEvent,
  Thread,
} from "@chef/domain";
import { SqlClient } from "@effect/sql";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { Effect, Exit, ManagedRuntime, Runtime, Schema } from "effect";

export interface Database {
  snapshot(): Promise<{
    machine: Machine;
    projects: ReadonlyArray<Project>;
    threads: ReadonlyArray<Thread>;
    sessions: ReadonlyArray<Session>;
    lastProjectId: string | null;
    disabledForgeHosts: ReadonlyArray<ForgeHost>;
  }>;
  createProject(name: string, repositories: ReadonlyArray<RepositoryLocation>): Promise<string>;
  renameProject(projectId: string, name: string): Promise<void>;
  attachRepositories(
    projectId: string,
    repositories: ReadonlyArray<RepositoryLocation>,
  ): Promise<void>;
  selectProject(projectId: string | null): Promise<void>;
  createThread(thread: Thread): Promise<Thread>;
  refreshThread(threadId: string, branch: string | null): Promise<void>;
  createTerminalSession(session: Session): Promise<void>;
  appendTerminalEvent(event: TerminalEvent): Promise<void>;
  terminalReplay(
    sessionId: string,
    after: number,
    through?: number,
  ): Promise<{
    session: Session;
    events: ReadonlyArray<TerminalEvent>;
    cursor: number;
    watermark: number;
  }>;
  interruptTerminalSessions(): Promise<void>;
  setForgeHostEnabled(host: ForgeHost, enabled: boolean): Promise<void>;
  close(): Promise<void>;
}

const StoredRepository = Schema.Struct({ ...Repository.fields, projectId: ProjectId });

export async function openDatabase(filename: string): Promise<Database> {
  const runtime = ManagedRuntime.make(SqliteClient.layer({ filename }));

  const migration = await runtime.runPromiseExit(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`CREATE TABLE IF NOT EXISTS machine (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), id TEXT NOT NULL)`;
          yield* sql`CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL)`;
          yield* sql`CREATE TABLE IF NOT EXISTS repositories (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id),
          name TEXT NOT NULL,
          repository_path TEXT NOT NULL,
          git_directory TEXT NOT NULL,
          remote_url TEXT,
          provider TEXT,
          owner TEXT,
          avatar_url TEXT,
          UNIQUE(project_id, git_directory)
        )`;

          const columns = yield* sql<{ name: string }>`PRAGMA table_info(projects)`;

          if (columns.some((column) => column.name === "repository_path")) {
            const legacy = yield* sql<{
              id: string;
              name: string;
              repository_path: string;
              git_directory: string;
            }>`SELECT id, name, repository_path, git_directory FROM projects`;

            for (const project of legacy) {
              if (!project.repository_path) continue;
              yield* sql`INSERT INTO repositories (id, project_id, name, repository_path, git_directory)
              VALUES (${randomUUID()}, ${project.id}, ${project.name}, ${project.repository_path}, ${project.git_directory})`;
            }

            yield* sql`DROP INDEX IF EXISTS projects_git_directory`;
            yield* sql`ALTER TABLE projects DROP COLUMN repository_path`;
            yield* sql`ALTER TABLE projects DROP COLUMN git_directory`;
          }

          yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS repositories_project_identity ON repositories(project_id, id)`;
          yield* sql`CREATE TABLE IF NOT EXISTS threads (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            repository_id TEXT NOT NULL,
            name TEXT NOT NULL,
            branch TEXT NOT NULL,
            workspace_path TEXT NOT NULL UNIQUE,
            FOREIGN KEY (project_id, repository_id) REFERENCES repositories(project_id, id)
          )`;

          const threadColumns = yield* sql<{ name: string }>`PRAGMA table_info(threads)`;

          if (!threadColumns.some((column) => column.name === "mode")) {
            yield* sql`CREATE TABLE threads_next (
              id TEXT PRIMARY KEY,
              project_id TEXT NOT NULL,
              repository_id TEXT NOT NULL,
              name TEXT NOT NULL,
              mode TEXT NOT NULL CHECK (mode IN ('worktree', 'checkout')),
              branch TEXT,
              workspace_path TEXT NOT NULL,
              UNIQUE(project_id, workspace_path),
              FOREIGN KEY (project_id, repository_id) REFERENCES repositories(project_id, id)
            )`;

            yield* sql`INSERT INTO threads_next
              SELECT id, project_id, repository_id, name, 'worktree', branch, workspace_path FROM threads`;

            yield* sql`DROP TABLE threads`;
            yield* sql`ALTER TABLE threads_next RENAME TO threads`;
          }
          yield* sql`CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            thread_id TEXT NOT NULL REFERENCES threads(id),
            kind TEXT NOT NULL CHECK (kind = 'terminal'),
            execution_id TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('running', 'exited', 'interrupted')),
            exit_code INTEGER
          )`;

          yield* sql`CREATE TABLE IF NOT EXISTS terminal_events (
            session_id TEXT NOT NULL REFERENCES sessions(id),
            sequence INTEGER NOT NULL,
            event TEXT NOT NULL,
            PRIMARY KEY (session_id, sequence)
          )`;

          yield* sql`CREATE TABLE IF NOT EXISTS navigation (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), project_id TEXT REFERENCES projects(id))`;
          yield* sql`INSERT OR IGNORE INTO navigation (singleton, project_id) VALUES (1, NULL)`;
          // Hosts come from CLI sign-ins; manually added ones are retired.
          yield* sql`DROP TABLE IF EXISTS forge_hosts`;
          yield* sql`CREATE TABLE IF NOT EXISTS disabled_forge_hosts (
          provider TEXT NOT NULL,
          hostname TEXT NOT NULL,
          PRIMARY KEY (provider, hostname)
        )`;

          const [version] = yield* sql<{ user_version: number }>`PRAGMA user_version`;

          if (version?.user_version === 0) {
            // Preserve exclusions from the former shared CLI section, once.
            yield* sql`INSERT OR IGNORE INTO disabled_forge_hosts (provider, hostname)
              SELECT 'forgejo', hostname FROM disabled_forge_hosts WHERE provider = 'gitea'`;

            yield* sql`PRAGMA user_version = 1`;
          }

          yield* sql`DROP TABLE IF EXISTS forge_preferences`;

          yield* sql`INSERT OR IGNORE INTO machine (singleton, id) VALUES (1, ${randomUUID()})`;
        }),
      );
    }),
  );

  if (Exit.isFailure(migration)) {
    await runtime.dispose();

    throw Runtime.makeFiberFailure(migration.cause);
  }

  const insertRepository = (projectId: string, repository: RepositoryLocation) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO repositories (id, project_id, name, repository_path, git_directory, remote_url, provider, owner, avatar_url)
      VALUES (${randomUUID()}, ${projectId}, ${repository.name}, ${repository.repositoryPath}, ${repository.gitDirectory},
        ${repository.remoteUrl}, ${repository.provider}, ${repository.owner}, ${repository.avatarUrl})
      ON CONFLICT(project_id, git_directory) DO NOTHING`;
    });

  return {
    snapshot: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [machine] = yield* sql`SELECT id FROM machine WHERE singleton = 1`;
          const projects = yield* sql<{
            id: string;
            name: string;
          }>`SELECT id, name FROM projects ORDER BY name, id`;

          const rows =
            yield* sql`SELECT id, project_id AS projectId, name, repository_path AS repositoryPath,
        remote_url AS remoteUrl, provider, owner, avatar_url AS avatarUrl FROM repositories ORDER BY name, id`;

          const repositories = Schema.decodeUnknownSync(Schema.Array(StoredRepository))(rows);
          const byProject = new Map<string, Repository[]>();

          for (const repository of repositories) {
            const items = byProject.get(repository.projectId);

            if (items) items.push(repository);
            else byProject.set(repository.projectId, [repository]);
          }

          const [navigation] =
            yield* sql`SELECT project_id AS lastProjectId FROM navigation WHERE singleton = 1`;

          const disabledForgeHosts =
            yield* sql`SELECT provider, hostname FROM disabled_forge_hosts ORDER BY provider, hostname`;

          const threads = yield* sql`SELECT id, project_id AS projectId,
            repository_id AS repositoryId, name, mode, branch, workspace_path AS workspacePath
            FROM threads ORDER BY name, id`;

          const sessions = yield* sql`SELECT id, thread_id AS threadId, kind,
            execution_id AS executionId, status, exit_code AS exitCode FROM sessions ORDER BY rowid`;

          return {
            machine: Schema.decodeUnknownSync(Machine)(machine),
            threads: Schema.decodeUnknownSync(Schema.Array(Thread))(threads),
            sessions: Schema.decodeUnknownSync(Schema.Array(Session))(sessions),
            projects: Schema.decodeUnknownSync(Schema.Array(Project))(
              projects.map((project) => ({
                ...project,
                repositories: byProject.get(project.id) ?? [],
              })),
            ),
            lastProjectId: Schema.decodeUnknownSync(
              Schema.Struct({ lastProjectId: Schema.NullOr(ProjectId) }),
            )(navigation).lastProjectId,
            disabledForgeHosts: Schema.decodeUnknownSync(Schema.Array(ForgeHost))(
              disabledForgeHosts,
            ),
          };
        }),
      ),
    createProject: (name, repositories) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const id = randomUUID();
          yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`INSERT INTO projects (id, name) VALUES (${id}, ${name.trim()})`;

              for (const repository of repositories) yield* insertRepository(id, repository);
            }),
          );

          return id;
        }),
      ),
    renameProject: (projectId, name) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`UPDATE projects SET name = ${name.trim()} WHERE id = ${projectId} RETURNING id`;

          if (rows.length === 0) return yield* Effect.fail(new Error("Projet introuvable"));
        }),
      ),
    attachRepositories: (projectId, repositories) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const projects = yield* sql`SELECT id FROM projects WHERE id = ${projectId}`;

              if (projects.length === 0) return yield* Effect.fail(new Error("Projet introuvable"));
              for (const repository of repositories) yield* insertRepository(projectId, repository);
            }),
          );
        }),
      ),
    createThread: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const thread = Schema.decodeUnknownSync(Thread)(input);
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const repositories = yield* sql`SELECT id FROM repositories
                WHERE id = ${thread.repositoryId} AND project_id = ${thread.projectId}`;

              if (repositories.length === 0)
                return yield* Effect.fail(
                  new Error("Repository no longer belongs to this Project"),
                );

              if (thread.mode === "checkout") {
                const [existing] = yield* sql`SELECT id, project_id AS projectId,
                  repository_id AS repositoryId, name, mode, branch, workspace_path AS workspacePath
                  FROM threads WHERE project_id = ${thread.projectId} AND workspace_path = ${thread.workspacePath}`;

                if (existing) {
                  yield* sql`UPDATE threads SET branch = ${thread.branch} WHERE id = ${existing.id}`;

                  return Schema.decodeUnknownSync(Thread)({ ...existing, branch: thread.branch });
                }
              }

              yield* sql`INSERT INTO threads (id, project_id, repository_id, name, mode, branch, workspace_path)
                VALUES (${thread.id}, ${thread.projectId}, ${thread.repositoryId},
                  ${thread.name}, ${thread.mode}, ${thread.branch}, ${thread.workspacePath})`;

              return thread;
            }),
          );
        }),
      ),
    refreshThread: (threadId, branch) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`UPDATE threads SET branch = ${branch} WHERE id = ${threadId}`;
        }),
      ),
    createTerminalSession: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const session = Schema.decodeUnknownSync(Session)(input);
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const threads = yield* sql`SELECT id FROM threads WHERE id = ${session.threadId}`;

              if (threads.length === 0)
                return yield* Effect.fail(new Error("Thread no longer exists"));

              yield* sql`INSERT INTO sessions (id, thread_id, kind, execution_id, status, exit_code)
                VALUES (${session.id}, ${session.threadId}, ${session.kind}, ${session.executionId},
                  ${session.status}, ${session.exitCode})`;
            }),
          );
        }),
      ),
    appendTerminalEvent: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const event = Schema.decodeUnknownSync(TerminalEvent)(input);
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const [session] = yield* sql<{ executionId: string; status: string }>`
                SELECT execution_id AS executionId, status FROM sessions WHERE id = ${event.sessionId}`;

              const [last] = yield* sql<{
                sequence: number;
              }>`SELECT COALESCE(MAX(sequence), 0) AS sequence
                FROM terminal_events WHERE session_id = ${event.sessionId}`;

              if (
                !session ||
                session.executionId !== event.executionId ||
                session.status !== "running" ||
                event.sequence !== (last?.sequence ?? 0) + 1
              )
                return yield* Effect.fail(new Error("Invalid terminal event transition"));

              yield* sql`INSERT INTO terminal_events (session_id, sequence, event)
                VALUES (${event.sessionId}, ${event.sequence}, ${JSON.stringify(event)})`;

              if (event.type === "exit")
                yield* sql`UPDATE sessions SET status = ${event.status}, exit_code = ${event.exitCode}
                  WHERE id = ${event.sessionId}`;
            }),
          );
        }),
      ),
    terminalReplay: (sessionId, after, through) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [row] = yield* sql`SELECT id, thread_id AS threadId, kind,
                execution_id AS executionId, status, exit_code AS exitCode FROM sessions WHERE id = ${sessionId}`;

              const session = Schema.decodeUnknownSync(Session)(row);
              const [last] = yield* sql<{
                sequence: number;
              }>`SELECT COALESCE(MAX(sequence), 0) AS sequence
                FROM terminal_events WHERE session_id = ${sessionId}`;

              const watermark = Math.min(through ?? Infinity, last?.sequence ?? 0);

              if (
                !Number.isSafeInteger(after) ||
                after < 0 ||
                after > watermark ||
                !Number.isSafeInteger(watermark)
              )
                return yield* Effect.fail(new Error("Invalid terminal replay cursor"));

              const rows = yield* sql<{ event: string }>`SELECT event FROM terminal_events
                WHERE session_id = ${sessionId} AND sequence > ${after} AND sequence <= ${watermark}
                ORDER BY sequence LIMIT 256`;

              const events = rows.map((item) =>
                Schema.decodeUnknownSync(Schema.parseJson(TerminalEvent))(item.event),
              );

              return { session, events, cursor: events.at(-1)?.sequence ?? after, watermark };
            }),
          );
        }),
      ),
    interruptTerminalSessions: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const sessions = yield* sql<{ id: string; executionId: string }>`
                SELECT id, execution_id AS executionId FROM sessions WHERE status = 'running'`;

              for (const session of sessions) {
                const [last] = yield* sql<{
                  sequence: number;
                }>`SELECT COALESCE(MAX(sequence), 0) AS sequence
                  FROM terminal_events WHERE session_id = ${session.id}`;

                const event: TerminalEvent = {
                  sessionId: session.id,
                  executionId: session.executionId,
                  sequence: (last?.sequence ?? 0) + 1,
                  type: "exit",
                  status: "interrupted",
                  exitCode: null,
                };

                yield* sql`INSERT INTO terminal_events (session_id, sequence, event)
                  VALUES (${session.id}, ${event.sequence}, ${JSON.stringify(event)})`;
              }

              yield* sql`UPDATE sessions SET status = 'interrupted', exit_code = NULL WHERE status = 'running'`;
            }),
          );
        }),
      ),
    selectProject: (projectId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              if (projectId !== null) {
                const projects = yield* sql`SELECT id FROM projects WHERE id = ${projectId}`;

                if (projects.length === 0)
                  return yield* Effect.fail(new Error("Projet introuvable"));
              }

              yield* sql`UPDATE navigation SET project_id = ${projectId} WHERE singleton = 1`;
            }),
          );
        }),
      ),
    setForgeHostEnabled: ({ provider, hostname }, enabled) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if (enabled)
            yield* sql`DELETE FROM disabled_forge_hosts WHERE provider = ${provider} AND hostname = ${hostname}`;
          else
            yield* sql`INSERT OR IGNORE INTO disabled_forge_hosts (provider, hostname) VALUES (${provider}, ${hostname})`;
        }),
      ),
    close: () => runtime.dispose(),
  };
}
