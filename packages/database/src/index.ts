import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

import {
  AgentAccount,
  AgentAccountSettings,
  ApprovalRule,
  Bot,
  ConversationEvent,
  defaultThreadLayout,
  defaultThreadName,
  DiffSession,
  Draft,
  ForgeHost,
  Machine,
  MessageAttachment,
  type MessageContext,
  Project,
  ProjectId,
  RephraseSettings,
  ConversationSettings,
  RunUsage,
  defaultRephraseSettings,
  defaultConversationSettings,
  Repository,
  RepositoryLocation,
  Session,
  TerminalEvent,
  TerminalSession,
  McpServerSettings,
  Thread,
  ThreadId,
  ThreadLayout,
  ThreadPane,
  ThreadSplit,
  ThreadWorkspace,
} from "@chef/domain";
import { Cause, Effect, Exit, ManagedRuntime, Option, Schema, Struct } from "effect";
import { SqlClient, SqlError } from "effect/sql";

import * as SqliteClient from "./sqlite-client";

type RunUsageEvent = Extract<ConversationEvent, { type: "run-usage" }>;

export type ActivityEvents = {
  threadStarts: ReadonlyArray<string>;
  prompts: ReadonlyArray<string>;
  cumulativeUsage: ReadonlyArray<RunUsageEvent>;
};

export const GenerationUsageKind = Schema.Literals([
  "rephrase",
  "draft",
  "commit-message",
  "cook-assistant",
]);

export type GenerationUsageKind = typeof GenerationUsageKind.Type;

export type GenerationUsage = {
  threadUsage: ReadonlyArray<RunUsageEvent>;
  standalone: ReadonlyArray<{ kind: GenerationUsageKind; createdAt: string; report: RunUsage }>;
};

type WithoutSequence<T> = T extends unknown ? Omit<T, "sequence" | "createdAt"> : never;

export type ConversationEventInput = WithoutSequence<ConversationEvent>;

export type ConversationRunContext = Omit<MessageContext, "attachments"> & {
  attachmentIds: ReadonlyArray<string>;
};

export type DraftContent = Pick<Draft, "title" | "body">;

export type StoredDevice = {
  readonly id: string;
  readonly name: string;
  readonly scopes: ReadonlyArray<string>;
  readonly clientKind: string | null;
  readonly platform: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string | null;
  readonly lastSeenIp: string | null;
  readonly revokedAt: string | null;
};

export type StoredRemoteListener = {
  readonly enabled: boolean;
  readonly host: string;
  readonly port: number;
  readonly publicUrl: string | null;
};

const PiCredentialTypeSchema = Schema.Literals(["api_key", "oauth"]);

export type PiCredentialType = typeof PiCredentialTypeSchema.Type;

// SAFETY: `sealed` is the SecretStore envelope of the whole credential; only its type is stored in the clear, so listing never opens a secret.
export type StoredPiCredential = {
  readonly agentAccountId: string;
  readonly providerId: string;
  readonly type: PiCredentialType;
  readonly sealed: string;
};

// SAFETY: `sealed` is the SecretStore envelope of the server's env or header values; only their names are in the clear, inside the settings.
export type StoredMcpServer = {
  readonly settings: McpServerSettings;
  readonly sealed: string | null;
};

// SAFETY: `sealed` is the SecretStore envelope of Pi's whole OAuth state for the server at that URL.
export type StoredMcpOAuthCredential = {
  readonly serverName: string;
  readonly serverUrl: string;
  readonly sealed: string;
};

// SAFETY: only explicit user toggles are stored; a discovered extension without a row is enabled.
export type StoredPiExtension = {
  readonly path: string;
  readonly enabled: boolean;
};

export class AgentAccountDisabledError extends Error {
  readonly field = "account";

  constructor() {
    super("This agent account is disabled. Enable it in Provider settings to start a new run.");
  }
}

export class BotNameTakenError extends Error {
  readonly field = "name";

  constructor() {
    super("Another bot already uses this name. Pick a different name.");
  }
}

export class AttachmentUnavailableError extends Error {
  readonly field = "attachment";

  constructor() {
    super("An attachment expired or was already sent. Attach the file again.");
  }
}

export interface Database {
  machine(): Promise<Machine>;
  renameMachine(name: string): Promise<void>;
  snapshot(): Promise<{
    machine: Machine;
    projects: ReadonlyArray<Project>;
    agentAccounts: ReadonlyArray<AgentAccount>;
    threads: ReadonlyArray<Thread>;
    sessions: ReadonlyArray<Session>;
    drafts: ReadonlyArray<Draft>;
    lastProjectId: string | null;
    lastThreadId: string | null;
    disabledForgeHosts: ReadonlyArray<ForgeHost>;
    agentAccountSettings: ReadonlyArray<AgentAccountSettings>;
    rephraseSettings: RephraseSettings;
    conversationSettings: ConversationSettings;
    bots: ReadonlyArray<Bot>;
    defaultBotId: string | null;
  }>;
  setRephraseSettings(settings: RephraseSettings): Promise<void>;
  setConversationSettings(settings: ConversationSettings): Promise<void>;
  agentAccountSettings(agentAccountId: string): Promise<AgentAccountSettings>;
  setAgentAccountModels(
    agentAccountId: string,
    models: AgentAccountSettings["models"],
  ): Promise<boolean>;
  setAgentAccountDefault(
    agentAccountId: string,
    model: AgentAccountSettings["defaultModel"],
    effort: AgentAccountSettings["defaultEffort"],
  ): Promise<boolean>;
  setAgentAccountTitleModel(
    agentAccountId: string,
    model: AgentAccountSettings["titleModel"],
  ): Promise<boolean>;
  renameAgentAccount(id: string, name: string): Promise<boolean>;
  setAgentAccountEnabled(id: string, enabled: boolean): Promise<boolean>;
  piCredential(agentAccountId: string, providerId: string): Promise<StoredPiCredential | null>;
  piCredentialTypes(
    agentAccountId: string,
  ): Promise<ReadonlyArray<Omit<StoredPiCredential, "sealed">>>;
  savePiCredential(credential: StoredPiCredential): Promise<boolean>;
  deletePiCredential(agentAccountId: string, providerId: string): Promise<void>;
  hasSealedSecrets(): Promise<boolean>;
  mcpServers(): Promise<ReadonlyArray<StoredMcpServer>>;
  mcpServer(name: string): Promise<StoredMcpServer | null>;
  createMcpServer(server: StoredMcpServer): Promise<boolean>;
  updateMcpServer(server: StoredMcpServer): Promise<boolean>;
  setMcpServerEnabled(name: string, enabled: boolean): Promise<boolean>;
  removeMcpServer(name: string): Promise<boolean>;
  mcpOAuthCredentials(): Promise<ReadonlyArray<StoredMcpOAuthCredential>>;
  saveMcpOAuthCredential(credential: StoredMcpOAuthCredential): Promise<boolean>;
  deleteMcpOAuthCredential(serverName: string): Promise<void>;
  piExtensions(): Promise<ReadonlyArray<StoredPiExtension>>;
  setPiExtensionEnabled(path: string, enabled: boolean): Promise<void>;
  createProject(name: string, repositories: ReadonlyArray<RepositoryLocation>): Promise<string>;
  renameProject(projectId: string, name: string): Promise<void>;
  attachRepositories(
    projectId: string,
    repositories: ReadonlyArray<RepositoryLocation>,
  ): Promise<void>;
  relocateRepository(
    projectId: string,
    repositoryId: string,
    repository: RepositoryLocation,
  ): Promise<"relocated" | "missing" | "duplicate">;
  setRepositoryBaseBranch(
    projectId: string,
    repositoryId: string,
    branch: Repository["baseBranch"],
  ): Promise<boolean>;
  setProjectImage(projectId: string, image: Project["image"]): Promise<boolean>;
  setProjectArchived(projectId: string, archived: boolean): Promise<boolean>;
  deleteProject(
    projectId: string,
  ): Promise<
    | { status: "deleted"; threadIds: ReadonlyArray<string>; attachmentIds: ReadonlyArray<string> }
    | { status: "missing" | "busy" }
  >;
  selectProject(projectId: string | null): Promise<void>;
  selectThread(threadId: string): Promise<void>;
  updateThread(thread: Thread): Promise<void>;
  renameThread(threadId: string, name: string): Promise<boolean>;
  nameThread(threadId: string, name: string): Promise<boolean>;
  setThreadArchived(threadId: string, archived: boolean): Promise<boolean>;
  deleteThreads(
    threadIds: ReadonlyArray<string>,
    scope: "archived" | "any",
  ): Promise<{ threadIds: ReadonlyArray<string>; attachmentIds: ReadonlyArray<string> }>;
  setThreadRead(threadId: string, read: boolean): Promise<boolean>;
  setThreadLayout(threadId: string, layout: ThreadLayout): Promise<void>;
  createDraft(draft: DraftContent & { projectId: string }): Promise<string | null>;
  updateDraft(draftId: string, draft: DraftContent): Promise<boolean>;
  deleteDraft(draftId: string): Promise<boolean>;
  markDraftLaunched(draftId: string, threadId: string): Promise<boolean>;
  beginConversationRun(
    thread: Thread,
    runId: string,
    prompt: string,
    create: boolean,
    context: ConversationRunContext,
  ): Promise<ReadonlyArray<ConversationEvent>>;
  appendUserMessage(
    threadId: string,
    runId: string,
    prompt: string,
    context: ConversationRunContext,
  ): Promise<ReadonlyArray<ConversationEvent>>;
  stageAttachment(attachment: MessageAttachment, threadId?: string): Promise<void>;
  threadAttachment(threadId: string, attachmentId: string): Promise<MessageAttachment | null>;
  stagedAttachment(attachmentId: string): Promise<MessageAttachment | null>;
  discardUnsentAttachments(
    stagedBefore: Date,
    storedIds: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<string>>;
  appendConversationEvent(event: ConversationEventInput): Promise<ConversationEvent>;
  beginChildRun(
    threadId: string,
    parentRunId: string,
    runId: string,
    task: string,
    tools: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<ConversationEvent>>;
  conversationReplay(
    threadId: string,
    after: number,
  ): Promise<{ events: ReadonlyArray<ConversationEvent>; cursor: number; watermark: number }>;
  conversationSession(threadId: string): Promise<{ sessionId: string; cwd: string | null } | null>;
  setConversationSession(threadId: string, sessionId: string, cwd: string): Promise<void>;
  interruptConversationRuns(): Promise<void>;
  createTerminalSession(session: TerminalSession): Promise<void>;
  openDiffSession(threadId: string, repositoryId: string): Promise<DiffSession>;
  selectDiffFile(sessionId: string, file: DiffSession["file"]): Promise<void>;
  appendTerminalEvent(event: TerminalEvent): Promise<void>;
  terminalReplay(
    sessionId: string,
    after: number,
    through?: number,
  ): Promise<{
    session: TerminalSession;
    events: ReadonlyArray<TerminalEvent>;
    cursor: number;
    watermark: number;
  }>;
  interruptTerminalSessions(): Promise<void>;
  setForgeHostEnabled(host: ForgeHost, enabled: boolean): Promise<void>;
  approvalRules(repositoryId: string): Promise<ReadonlyArray<ApprovalRule>>;
  activityEvents(projectId: string | null, since: string): Promise<ActivityEvents>;
  recordGenerationUsage(kind: GenerationUsageKind, report: RunUsage): Promise<void>;
  generationUsage(): Promise<GenerationUsage>;
  addApprovalRule(repositoryId: string, rule: ApprovalRule): Promise<void>;
  devices(): Promise<ReadonlyArray<StoredDevice>>;
  deviceByTokenHash(tokenHash: string): Promise<StoredDevice | null>;
  createDevice(device: StoredDevice, tokenHash: string): Promise<void>;
  renameDevice(deviceId: string, name: string): Promise<boolean>;
  revokeDevice(deviceId: string): Promise<boolean>;
  markDeviceSeen(
    deviceId: string,
    seen: { readonly at: string; readonly ip: string | null; readonly unseenSince: string },
  ): Promise<boolean>;
  remoteListener(): Promise<StoredRemoteListener | null>;
  setRemoteListener(listener: StoredRemoteListener): Promise<void>;
  bots(): Promise<ReadonlyArray<Bot>>;
  bot(botId: string): Promise<Bot | null>;
  createBot(bot: Omit<Bot, "position">): Promise<Bot>;
  updateBot(botId: string, patch: BotPatch): Promise<Bot | null>;
  setBotArchived(botId: string, archived: boolean): Promise<boolean>;
  reorderBots(botIds: ReadonlyArray<string>): Promise<boolean>;
  setDefaultBotId(botId: string | null): Promise<boolean>;
  close(): Promise<void>;
}

export type BotPatch = Partial<Omit<Bot, "id" | "position" | "createdAt" | "archivedAt">>;

type BotRow = {
  id: string;
  name: string;
  title: string;
  description: string;
  instructions: string;
  image: string | null;
  harnessId: string;
  agentAccountId: string | null;
  model: string | null;
  effort: string | null;
  approvalMode: string;
  skills: string;
  mcpServers: string;
  availability: string;
  position: number;
  createdAt: string;
  archivedAt: string | null;
};

const botColumns = `id, name, title, description, instructions, image, harness_id AS harnessId,
  agent_account_id AS agentAccountId, model, effort, approval_mode AS approvalMode,
  skills_json AS skills, mcp_servers_json AS mcpServers, availability_json AS availability,
  position, created_at AS createdAt, archived_at AS archivedAt`;

const StoredBot = Schema.Struct({
  ...Bot.fields,
  skills: Schema.fromJsonString(Bot.fields.skills),
  mcpServers: Schema.fromJsonString(Bot.fields.mcpServers),
  availability: Schema.fromJsonString(Bot.fields.availability),
});

const decodeBot = Schema.decodeUnknownSync(StoredBot);

type McpServerRow = {
  name: string;
  description: string;
  transport: string;
  sealed: string | null;
  enabled: number;
  exposure: string;
  createdAt: string;
};

const mcpServerColumns = `name, description, transport_json AS transport, secrets_sealed AS sealed,
  enabled, exposure, created_at AS createdAt`;

const decodeMcpServerSettings = Schema.decodeUnknownSync(
  Schema.Struct({
    ...McpServerSettings.fields,
    transport: Schema.fromJsonString(McpServerSettings.fields.transport),
  }),
);

const storedMcpServer = ({ sealed, enabled, ...row }: McpServerRow): StoredMcpServer => ({
  settings: decodeMcpServerSettings({ ...row, enabled: enabled === 1 }),
  sealed,
});

const StoredRepository = Schema.Struct({ ...Repository.fields, projectId: ProjectId });

const DraftContent = Draft.mapFields(Struct.pick(["title", "body"]));

function decodeDraftContent(input: DraftContent): DraftContent {
  return Schema.decodeUnknownSync(DraftContent)({ ...input, title: input.title.trim() });
}

type DeviceRow = {
  id: string;
  name: string;
  scopes: string;
  clientKind: string | null;
  platform: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  lastSeenIp: string | null;
  revokedAt: string | null;
};

const deviceColumns = `id, name, scopes, client_kind AS clientKind, platform, created_at AS createdAt,
  last_seen_at AS lastSeenAt, last_seen_ip AS lastSeenIp, revoked_at AS revokedAt`;

const StoredDeviceScopes = Schema.fromJsonString(Schema.Array(Schema.String));

function storedDevice(row: DeviceRow): StoredDevice {
  return { ...row, scopes: Schema.decodeUnknownSync(StoredDeviceScopes)(row.scopes) };
}

export async function openDatabase(filename: string): Promise<Database> {
  const runtime = ManagedRuntime.make(SqliteClient.layer(filename));

  const migration = await runtime.runPromiseExit(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`PRAGMA foreign_keys = OFF`;
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`CREATE TABLE IF NOT EXISTS machine (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), id TEXT NOT NULL)`;
            const machineColumns = yield* sql<{ name: string }>`PRAGMA table_info(machine)`;

            if (!machineColumns.some((column) => column.name === "name"))
              yield* sql`ALTER TABLE machine ADD COLUMN name TEXT`;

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

            const projectColumns = yield* sql<{ name: string }>`PRAGMA table_info(projects)`;

            if (!projectColumns.some((column) => column.name === "image"))
              yield* sql`ALTER TABLE projects ADD COLUMN image TEXT`;

            if (!projectColumns.some((column) => column.name === "archived_at"))
              yield* sql`ALTER TABLE projects ADD COLUMN archived_at TEXT`;

            const repositoryColumns = yield* sql<{ name: string }>`PRAGMA table_info(repositories)`;

            if (!repositoryColumns.some((column) => column.name === "base_branch"))
              yield* sql`ALTER TABLE repositories ADD COLUMN base_branch TEXT`;

            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS repositories_project_identity ON repositories(project_id, id)`;
            const threadColumns = yield* sql<{ name: string }>`PRAGMA table_info(threads)`;
            const legacyThreads = threadColumns.some((column) => column.name === "repository_id")
              ? yield* sql<{
                  id: string;
                  projectId: string;
                  repositoryId: string;
                  name: string;
                  mode: "worktree" | "checkout";
                  branch: string | null;
                  workspacePath: string;
                }>`
                SELECT id, project_id AS projectId, repository_id AS repositoryId, name,
                  ${sql.unsafe(threadColumns.some((column) => column.name === "mode") ? "mode" : "'worktree'")} AS mode,
                  branch, workspace_path AS workspacePath FROM threads`
              : [];

            if (threadColumns.some((column) => column.name === "repository_id")) {
              yield* sql`CREATE TABLE threads_next (
              id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
              name TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('worktree', 'checkout')),
              harness_id TEXT, harness_session_id TEXT, UNIQUE(id, project_id)
            )`;

              for (const thread of legacyThreads)
                yield* sql`INSERT INTO threads_next (id, project_id, name, mode)
                VALUES (${thread.id}, ${thread.projectId}, ${thread.name}, ${thread.mode})`;

              yield* sql`DROP TABLE threads`;
              yield* sql`ALTER TABLE threads_next RENAME TO threads`;
            }

            yield* sql`CREATE TABLE IF NOT EXISTS threads (
            id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
            name TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('worktree', 'checkout')),
            harness_id TEXT, harness_session_id TEXT, UNIQUE(id, project_id)
          )`;

            yield* sql`CREATE TABLE IF NOT EXISTS thread_workspaces (
            thread_id TEXT NOT NULL, project_id TEXT NOT NULL, repository_id TEXT NOT NULL,
            branch TEXT, workspace_path TEXT NOT NULL,
            PRIMARY KEY (thread_id, repository_id),
            FOREIGN KEY (thread_id, project_id) REFERENCES threads(id, project_id),
            FOREIGN KEY (project_id, repository_id) REFERENCES repositories(project_id, id)
          )`;

            for (const thread of legacyThreads)
              yield* sql`INSERT INTO thread_workspaces (thread_id, project_id, repository_id, branch, workspace_path)
              VALUES (${thread.id}, ${thread.projectId}, ${thread.repositoryId}, ${thread.branch}, ${thread.workspacePath})`;

            yield* sql`CREATE TABLE IF NOT EXISTS conversation_runs (
            id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id), status TEXT NOT NULL
          )`;

            const runColumns = yield* sql<{ name: string }>`PRAGMA table_info(conversation_runs)`;

            if (!runColumns.some((column) => column.name === "parent_run_id")) {
              yield* sql`ALTER TABLE conversation_runs ADD COLUMN parent_run_id TEXT REFERENCES conversation_runs(id)`;
              yield* sql`DROP INDEX IF EXISTS conversation_active_run`;
            }

            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS conversation_active_run ON conversation_runs(thread_id)
            WHERE parent_run_id IS NULL AND status IN ('preparing', 'running', 'awaiting-approval')`;

            yield* sql`CREATE TABLE IF NOT EXISTS conversation_events (
            thread_id TEXT NOT NULL REFERENCES threads(id), run_id TEXT NOT NULL REFERENCES conversation_runs(id),
            sequence INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (thread_id, sequence)
          )`;

            yield* sql`CREATE TABLE IF NOT EXISTS attachments (
            id TEXT PRIMARY KEY, thread_id TEXT REFERENCES threads(id), name TEXT NOT NULL,
            media_type TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL
          )`;

            yield* sql`CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            thread_id TEXT NOT NULL REFERENCES threads(id),
            kind TEXT NOT NULL CHECK (kind = 'terminal'),
            execution_id TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('running', 'exited', 'interrupted')),
            exit_code INTEGER
          )`;

            const threadColumnsNow = yield* sql<{ name: string }>`PRAGMA table_info(threads)`;

            if (!threadColumnsNow.some((column) => column.name === "harness_session_cwd"))
              yield* sql`ALTER TABLE threads ADD COLUMN harness_session_cwd TEXT`;

            if (!threadColumnsNow.some((column) => column.name === "resume_token"))
              yield* sql`ALTER TABLE threads ADD COLUMN resume_token TEXT`;

            yield* sql`CREATE TABLE IF NOT EXISTS agent_accounts (
            id TEXT PRIMARY KEY,
            harness_id TEXT NOT NULL,
            name TEXT NOT NULL,
            config_directory TEXT,
            enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
            UNIQUE (harness_id, name)
          )`;

            const accountColumns = yield* sql<{ name: string }>`PRAGMA table_info(agent_accounts)`;

            if (!accountColumns.some((column) => column.name === "enabled"))
              yield* sql`ALTER TABLE agent_accounts ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1
                CHECK (enabled IN (0, 1))`;

            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS agent_accounts_default ON agent_accounts(harness_id)
            WHERE config_directory IS NULL`;

            if (!threadColumnsNow.some((column) => column.name === "agent_account_id"))
              yield* sql`ALTER TABLE threads ADD COLUMN agent_account_id TEXT REFERENCES agent_accounts(id)`;

            if (!threadColumnsNow.some((column) => column.name === "model"))
              yield* sql`ALTER TABLE threads ADD COLUMN model TEXT`;

            if (!threadColumnsNow.some((column) => column.name === "effort"))
              yield* sql`ALTER TABLE threads ADD COLUMN effort TEXT
                CHECK (effort IN ('low', 'medium', 'high', 'xhigh', 'max'))`;

            if (!threadColumnsNow.some((column) => column.name === "approval_mode"))
              yield* sql`ALTER TABLE threads ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'ask'
                CHECK (approval_mode IN ('ask', 'auto'))`;

            if (!threadColumnsNow.some((column) => column.name === "last_activity_at")) {
              yield* sql`ALTER TABLE threads ADD COLUMN last_activity_at TEXT NOT NULL DEFAULT ''`;
              yield* sql`UPDATE threads SET last_activity_at = COALESCE(
                (SELECT MAX(json_extract(event, '$.createdAt')) FROM conversation_events
                  WHERE thread_id = threads.id),
                ${new Date().toISOString()}
              )`;
            }

            if (!threadColumnsNow.some((column) => column.name === "last_read_at")) {
              yield* sql`ALTER TABLE threads ADD COLUMN last_read_at TEXT`;
              yield* sql`UPDATE threads SET last_read_at = last_activity_at`;
            }

            if (!threadColumnsNow.some((column) => column.name === "archived_at"))
              yield* sql`ALTER TABLE threads ADD COLUMN archived_at TEXT`;

            yield* sql`CREATE TABLE IF NOT EXISTS agent_account_settings (
            agent_account_id TEXT PRIMARY KEY REFERENCES agent_accounts(id) ON DELETE CASCADE,
            binary_path TEXT,
            launch_arguments TEXT NOT NULL DEFAULT '[]',
            auto_compact_window INTEGER
          )`;

            const settingsColumns = yield* sql<{
              name: string;
            }>`PRAGMA table_info(agent_account_settings)`;

            if (!settingsColumns.some((column) => column.name === "default_model"))
              yield* sql`ALTER TABLE agent_account_settings ADD COLUMN default_model TEXT`;

            if (!settingsColumns.some((column) => column.name === "default_effort"))
              yield* sql`ALTER TABLE agent_account_settings ADD COLUMN default_effort TEXT
                CHECK (default_effort IN ('low', 'medium', 'high', 'xhigh', 'max'))`;

            if (!settingsColumns.some((column) => column.name === "title_model"))
              yield* sql`ALTER TABLE agent_account_settings ADD COLUMN title_model TEXT`;

            yield* sql`CREATE TABLE IF NOT EXISTS agent_account_models (
            agent_account_id TEXT NOT NULL REFERENCES agent_accounts(id) ON DELETE CASCADE,
            model_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            name TEXT,
            custom INTEGER NOT NULL CHECK (custom IN (0, 1)),
            favorite INTEGER NOT NULL CHECK (favorite IN (0, 1)),
            enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
            PRIMARY KEY (agent_account_id, model_id)
          )`;

            yield* sql`CREATE TABLE IF NOT EXISTS diff_sessions (
            id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, project_id TEXT NOT NULL,
            repository_id TEXT NOT NULL, path TEXT, staged INTEGER NOT NULL DEFAULT 0,
            UNIQUE (thread_id, repository_id),
            FOREIGN KEY (thread_id, project_id) REFERENCES threads(id, project_id),
            FOREIGN KEY (project_id, repository_id) REFERENCES repositories(project_id, id)
          )`;

            const sessionColumns = yield* sql<{ name: string }>`PRAGMA table_info(sessions)`;

            if (!sessionColumns.some((column) => column.name === "repository_id")) {
              yield* sql`ALTER TABLE sessions ADD COLUMN repository_id TEXT REFERENCES repositories(id)`;
              yield* sql`UPDATE sessions SET repository_id = (
              SELECT repository_id FROM thread_workspaces WHERE thread_id = sessions.thread_id
            ) WHERE (SELECT COUNT(*) FROM thread_workspaces WHERE thread_id = sessions.thread_id) = 1`;
            }

            if (!threadColumnsNow.some((column) => column.name === "layout_json")) {
              yield* sql.unsafe(
                `ALTER TABLE threads ADD COLUMN layout_json TEXT NOT NULL DEFAULT '${JSON.stringify(defaultThreadLayout)}'`,
              );

              const legacyLayouts = threadColumnsNow.some(
                (column) => column.name === "layout_panel",
              )
                ? yield* sql<{
                    id: string;
                    panel: string;
                    size: number;
                    repositoryId: string | null;
                  }>`
                    SELECT id, layout_panel AS panel, layout_size AS size,
                      layout_repository_id AS repositoryId FROM threads`
                : (yield* sql<{ id: string }>`SELECT id FROM threads`).map((thread) => ({
                    ...thread,
                    panel: "terminal",
                    size: 40,
                    repositoryId: null,
                  }));

              for (const legacy of legacyLayouts) {
                const workspaces = yield* sql<{ repositoryId: string }>`
                  SELECT repository_id AS repositoryId FROM thread_workspaces WHERE thread_id = ${legacy.id}`;

                const repositoryId =
                  legacy.repositoryId ??
                  (workspaces.length === 1 ? workspaces[0]!.repositoryId : null);

                const terminals = yield* sql<{ id: string; repositoryId: string | null }>`
                  SELECT id, repository_id AS repositoryId FROM sessions WHERE thread_id = ${legacy.id} ORDER BY rowid`;

                let selected: (typeof terminals)[number] | undefined;

                for (const session of terminals)
                  if (repositoryId !== null && session.repositoryId === repositoryId)
                    selected = session;

                const panes: ThreadLayout["panes"][number][] = [
                  { id: "chat", kind: "chat", repositoryId: null, sessionId: null },
                  {
                    id: "terminal",
                    kind: "terminal",
                    repositoryId,
                    sessionId: selected?.id ?? null,
                  },
                ];

                for (const session of terminals)
                  if (
                    session.id !== selected?.id &&
                    session.repositoryId !== null &&
                    panes.length < 31
                  )
                    panes.push({
                      id: session.id,
                      kind: "terminal",
                      repositoryId: session.repositoryId,
                      sessionId: session.id,
                    });

                if (legacy.panel === "changes")
                  panes.push({ id: "changes", kind: "changes", repositoryId, sessionId: null });

                const layout: ThreadLayout = {
                  rootId: "initial-split",
                  panes,
                  groups: panes.map((pane) => ({
                    id: pane.id,
                    tabIds: [pane.id],
                    activeTabId: pane.id,
                  })),
                  splits: [
                    {
                      id: "initial-split",
                      orientation: "vertical",
                      first: "chat",
                      second: legacy.panel === "changes" ? "changes" : "terminal",
                      ratio: 100 - legacy.size,
                    },
                  ],
                };

                yield* sql`UPDATE threads SET layout_json = ${JSON.stringify(layout)} WHERE id = ${legacy.id}`;
              }

              if (threadColumnsNow.some((column) => column.name === "layout_panel")) {
                yield* sql`ALTER TABLE threads DROP COLUMN layout_panel`;
                yield* sql`ALTER TABLE threads DROP COLUMN layout_size`;
                yield* sql`ALTER TABLE threads DROP COLUMN layout_repository_id`;
              }
            }

            const ungrouped = yield* sql<{ id: string; layout: string }>`
              SELECT id, layout_json AS layout FROM threads
              WHERE json_type(layout_json, '$.groups') IS NULL`;

            for (const row of ungrouped) {
              const previous = Schema.decodeUnknownSync(
                Schema.fromJsonString(
                  Schema.Struct({
                    rootId: Schema.NullOr(Schema.String),
                    panes: Schema.Array(ThreadPane),
                    splits: Schema.Array(ThreadSplit),
                  }),
                ),
              )(row.layout);

              const layout = Schema.decodeUnknownSync(ThreadLayout)({
                ...previous,
                groups: previous.panes.map((pane) => ({
                  id: pane.id,
                  tabIds: [pane.id],
                  activeTabId: pane.id,
                })),
              });

              yield* sql`UPDATE threads SET layout_json = ${JSON.stringify(layout)} WHERE id = ${row.id}`;
            }

            yield* sql`CREATE TABLE IF NOT EXISTS terminal_events (
            session_id TEXT NOT NULL REFERENCES sessions(id),
            sequence INTEGER NOT NULL,
            event TEXT NOT NULL,
            PRIMARY KEY (session_id, sequence)
          )`;

            yield* sql`CREATE TABLE IF NOT EXISTS navigation (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), project_id TEXT REFERENCES projects(id))`;
            yield* sql`INSERT OR IGNORE INTO navigation (singleton, project_id) VALUES (1, NULL)`;
            const navigationColumns = yield* sql<{ name: string }>`PRAGMA table_info(navigation)`;

            if (!navigationColumns.some((column) => column.name === "thread_id"))
              yield* sql`ALTER TABLE navigation ADD COLUMN thread_id TEXT REFERENCES threads(id)`;

            yield* sql`DROP TABLE IF EXISTS forge_hosts`;
            yield* sql`CREATE TABLE IF NOT EXISTS disabled_forge_hosts (
          provider TEXT NOT NULL,
          hostname TEXT NOT NULL,
          PRIMARY KEY (provider, hostname)
        )`;

            yield* sql`CREATE TABLE IF NOT EXISTS rephrase_settings (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          settings TEXT NOT NULL
        )`;

            yield* sql`CREATE TABLE IF NOT EXISTS conversation_settings (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          settings TEXT NOT NULL
        )`;

            yield* sql`CREATE TABLE IF NOT EXISTS generation_usage (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          created_at TEXT NOT NULL,
          report TEXT NOT NULL
        )`;

            yield* sql`CREATE TABLE IF NOT EXISTS approval_rules (
          repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
          rule TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (repository_id, rule)
        )`;

            yield* sql`CREATE TABLE IF NOT EXISTS drafts (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id),
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          launched_thread_id TEXT REFERENCES threads(id),
          launched_at TEXT
        )`;

            // SAFETY: idempotent and outside user_version, so this table never competes for a version number with another branch.
            yield* sql`CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          scopes TEXT NOT NULL,
          client_kind TEXT,
          platform TEXT,
          token_hash TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          last_seen_at TEXT,
          last_seen_ip TEXT,
          revoked_at TEXT
        )`;

            // SAFETY: idempotent and outside user_version, like devices, so Brigade never competes for a version number with another branch.
            yield* sql`CREATE TABLE IF NOT EXISTS bots (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          instructions TEXT NOT NULL,
          image TEXT,
          harness_id TEXT NOT NULL,
          agent_account_id TEXT REFERENCES agent_accounts(id) ON DELETE SET NULL,
          model TEXT,
          effort TEXT,
          approval_mode TEXT NOT NULL,
          skills_json TEXT NOT NULL,
          mcp_servers_json TEXT NOT NULL,
          availability_json TEXT NOT NULL,
          position INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          archived_at TEXT
        )`;

            yield* sql`CREATE INDEX IF NOT EXISTS bots_position ON bots(position, id)`;

            // SAFETY: @bot mentions resolve by name, so active names are unique regardless of case; archiving frees a name.
            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS bots_active_name ON bots(lower(name))
            WHERE archived_at IS NULL`;

            yield* sql`CREATE TABLE IF NOT EXISTS brigade_settings (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          default_bot_id TEXT REFERENCES bots(id) ON DELETE SET NULL
        )`;

            yield* sql`CREATE TABLE IF NOT EXISTS remote_listener (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
          host TEXT NOT NULL,
          port INTEGER NOT NULL,
          public_url TEXT
        )`;

            // SAFETY: idempotent and outside user_version, like devices, so extension toggles never compete for a version number with another branch. A missing row means enabled; only explicit toggles are stored.
            yield* sql`CREATE TABLE IF NOT EXISTS pi_extensions (
          path TEXT PRIMARY KEY,
          enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
          updated_at TEXT NOT NULL
        )`;

            const draftColumns = yield* sql<{ name: string }>`PRAGMA table_info(drafts)`;

            if (draftColumns.some((column) => column.name === "prompt")) {
              yield* sql`ALTER TABLE drafts RENAME COLUMN prompt TO body`;
              yield* sql`ALTER TABLE drafts DROP COLUMN mentions_json`;
            }

            const [version] = yield* sql<{ user_version: number }>`PRAGMA user_version`;

            if (version?.user_version === 0) {
              yield* sql`INSERT OR IGNORE INTO disabled_forge_hosts (provider, hostname)
              SELECT 'forgejo', hostname FROM disabled_forge_hosts WHERE provider = 'gitea'`;

              yield* sql`PRAGMA user_version = 1`;
            }

            // SAFETY: version 2 seeded the Claude Code default account; version 12 seeds the default Pi account instead and moves every Claude Thread to it.
            if ((version?.user_version ?? 0) < 2) yield* sql`PRAGMA user_version = 2`;

            if ((version?.user_version ?? 0) < 3) yield* sql`PRAGMA user_version = 3`;

            if ((version?.user_version ?? 0) < 4) {
              yield* sql`UPDATE conversation_events SET event = json_set(event, '$.context',
                json_object('mentions', json('[]'), 'attachments',
                  json(coalesce(json_extract(event, '$.context.attachments'), '[]'))))
              WHERE json_extract(event, '$.type') = 'message-start'
                AND json_type(event, '$.context') = 'object'
                AND json_type(event, '$.context.mentions') IS NULL`;

              yield* sql`PRAGMA user_version = 4`;
            }

            if ((version?.user_version ?? 0) < 5) {
              const [rephraseUsage] = yield* sql`SELECT name FROM sqlite_master
                WHERE type = 'table' AND name = 'rephrase_usage'`;

              if (rephraseUsage) {
                yield* sql`INSERT INTO generation_usage (id, kind, created_at, report)
                  SELECT id, 'rephrase', created_at, report FROM rephrase_usage`;

                yield* sql`DROP TABLE rephrase_usage`;
              }

              yield* sql`PRAGMA user_version = 5`;
            }

            if ((version?.user_version ?? 0) < 6) {
              const legacyAccountColumns = yield* sql<{
                name: string;
              }>`PRAGMA table_info(agent_accounts)`;

              const engineConfig = legacyAccountColumns.some(
                (column) => column.name === "engine_config",
              )
                ? "engine_config"
                : "NULL";

              yield* sql`CREATE TABLE agent_accounts_new (
                id TEXT PRIMARY KEY,
                harness_id TEXT NOT NULL,
                name TEXT NOT NULL,
                config_directory TEXT,
                enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
                engine_config TEXT,
                UNIQUE (harness_id, name)
              )`;

              yield* sql`INSERT INTO agent_accounts_new
                (id, harness_id, name, config_directory, enabled, engine_config)
                SELECT id, harness_id, name, config_directory, enabled, ${sql.unsafe(engineConfig)}
                FROM agent_accounts`;

              yield* sql`DROP TABLE agent_accounts`;
              yield* sql`ALTER TABLE agent_accounts_new RENAME TO agent_accounts`;
              yield* sql`CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id)
                WHERE config_directory IS NULL`;

              yield* sql`UPDATE threads SET resume_token = json_object(
                  'engine', COALESCE(harness_id, 'claude'),
                  'value', harness_session_id,
                  'cwd', harness_session_cwd
                ) WHERE harness_session_id IS NOT NULL AND resume_token IS NULL`;

              yield* sql`CREATE INDEX IF NOT EXISTS conversation_events_type
                ON conversation_events(json_extract(event, '$.type'))`;

              yield* sql`PRAGMA user_version = 6`;
            }

            // SAFETY: each custom ACP agent is its own config-less account, so the one-native-account rule no longer covers them.
            if ((version?.user_version ?? 0) < 7) {
              yield* sql`DROP INDEX IF EXISTS agent_accounts_default`;
              yield* sql`CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id)
                WHERE config_directory IS NULL AND harness_id <> 'custom-acp'`;

              yield* sql`PRAGMA user_version = 7`;
            }

            // SAFETY: the bots and brigade_settings tables are created above; version 8 only records that they exist.
            if ((version?.user_version ?? 0) < 8) yield* sql`PRAGMA user_version = 8`;

            // SAFETY: Chef ran only Claude and Pi. Foreign keys are off here, so this does by hand what their ON DELETE clauses would: accounts of removed engines leave with their settings and models, their Threads keep their history and continue on the default Claude account in a fresh session, and their bots move to that account.
            if ((version?.user_version ?? 0) < 9) {
              yield* sql`UPDATE threads SET harness_id = 'claude',
                agent_account_id = (SELECT id FROM agent_accounts
                  WHERE harness_id = 'claude' AND config_directory IS NULL),
                model = NULL, effort = NULL, resume_token = NULL
              WHERE harness_id NOT IN ('claude', 'pi')
                OR (harness_id IS NOT NULL AND agent_account_id IN (
                  SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi')))`;

              yield* sql`UPDATE threads SET agent_account_id = NULL WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi'))`;

              yield* sql`UPDATE bots SET harness_id = 'claude',
                agent_account_id = (SELECT id FROM agent_accounts
                  WHERE harness_id = 'claude' AND config_directory IS NULL),
                model = NULL, effort = NULL
              WHERE harness_id NOT IN ('claude', 'pi')`;

              yield* sql`UPDATE bots SET agent_account_id = NULL WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi'))`;

              yield* sql`UPDATE rephrase_settings SET settings = json_set(settings,
                  '$.agentAccountId', NULL, '$.model', NULL, '$.effort', NULL)
                WHERE json_valid(settings) AND json_extract(settings, '$.agentAccountId') IN (
                  SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi'))`;

              yield* sql`DELETE FROM agent_account_settings WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi'))`;

              yield* sql`DELETE FROM agent_account_models WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi'))`;

              yield* sql`DELETE FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi')`;
              yield* sql`DROP INDEX IF EXISTS agent_accounts_default`;
              yield* sql`CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id)
                WHERE config_directory IS NULL`;

              const engineConfig = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(agent_accounts)`).some(
                (column) => column.name === "engine_config",
              );

              if (engineConfig) yield* sql`ALTER TABLE agent_accounts DROP COLUMN engine_config`;

              yield* sql`PRAGMA user_version = 9`;
            }

            // SAFETY: Pi now runs inside the daemon on Chef's own sessions; Threads that resumed a Pi CLI session in ~/.pi keep their history and continue in a fresh session, since Chef never opens ~/.pi.
            if ((version?.user_version ?? 0) < 10) {
              yield* sql`UPDATE threads SET resume_token = NULL WHERE harness_id = 'pi'`;

              yield* sql`CREATE TABLE IF NOT EXISTS pi_credentials (
                agent_account_id TEXT NOT NULL REFERENCES agent_accounts(id) ON DELETE CASCADE,
                provider_id TEXT NOT NULL,
                type TEXT NOT NULL CHECK (type IN ('api_key', 'oauth')),
                sealed TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (agent_account_id, provider_id)
              )`;

              yield* sql`PRAGMA user_version = 10`;
            }

            // SAFETY: Pi's MCP tools are named after a server's namespace (its name with - read as _), so two names that share a namespace can't both exist; env and header values, and OAuth state, are only stored sealed.
            if ((version?.user_version ?? 0) < 11) {
              yield* sql`CREATE TABLE IF NOT EXISTS mcp_servers (
                name TEXT PRIMARY KEY,
                namespace TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL,
                transport_json TEXT NOT NULL,
                secrets_sealed TEXT,
                enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
                exposure TEXT NOT NULL CHECK (exposure IN ('codemode', 'deferred', 'direct', 'hidden')),
                created_at TEXT NOT NULL
              )`;

              yield* sql`CREATE TABLE IF NOT EXISTS mcp_oauth_credentials (
                server_name TEXT PRIMARY KEY REFERENCES mcp_servers(name) ON DELETE CASCADE,
                server_url TEXT NOT NULL,
                sealed TEXT NOT NULL,
                updated_at TEXT NOT NULL
              )`;

              yield* sql`PRAGMA user_version = 11`;
            }

            // SAFETY: Chef runs only Pi. Foreign keys are off here, so this does by hand what their ON DELETE clauses would. Every step is idempotent and checks the columns it drops, since a database can reach this version from any earlier shape. Claude Threads keep their history (rewound runs leave it for good) and continue on the default Pi account in a fresh session without a model or effort; their bots and rephrase settings follow; Claude accounts leave with their settings and models; and the columns of plan mode, fast mode, rewind, Claude profiles and CLI runtime settings go.
            if ((version?.user_version ?? 0) < 12) {
              yield* sql`INSERT INTO agent_accounts (id, harness_id, name, enabled)
                SELECT ${randomUUID()}, 'pi', 'Pi', 1
                WHERE NOT EXISTS (SELECT 1 FROM agent_accounts WHERE harness_id = 'pi')`;

              yield* sql`UPDATE threads SET harness_id = 'pi',
                agent_account_id = (SELECT id FROM agent_accounts WHERE harness_id = 'pi'),
                model = NULL, effort = NULL, resume_token = NULL
              WHERE harness_id <> 'pi'
                OR (harness_id IS NOT NULL AND agent_account_id IN (
                  SELECT id FROM agent_accounts WHERE harness_id <> 'pi'))`;

              yield* sql`UPDATE threads SET agent_account_id = NULL WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id <> 'pi')`;

              yield* sql`UPDATE bots SET harness_id = 'pi',
                agent_account_id = (SELECT id FROM agent_accounts WHERE harness_id = 'pi'),
                model = NULL, effort = NULL
              WHERE harness_id <> 'pi' OR agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id <> 'pi')`;

              yield* sql`UPDATE rephrase_settings SET settings = json_set(settings,
                  '$.agentAccountId', NULL, '$.model', NULL, '$.effort', NULL)
                WHERE json_valid(settings) AND json_extract(settings, '$.agentAccountId') IN (
                  SELECT id FROM agent_accounts WHERE harness_id <> 'pi')`;

              yield* sql`DELETE FROM agent_account_settings WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id <> 'pi')`;

              yield* sql`DELETE FROM agent_account_models WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id <> 'pi')`;

              yield* sql`DELETE FROM pi_credentials WHERE agent_account_id IN (
                SELECT id FROM agent_accounts WHERE harness_id <> 'pi')`;

              yield* sql`DELETE FROM agent_accounts WHERE harness_id <> 'pi'`;

              yield* sql`DELETE FROM conversation_events WHERE EXISTS (
                SELECT 1 FROM conversation_events AS rewind, json_each(rewind.event, '$.runIds') AS rewound
                WHERE rewind.thread_id = conversation_events.thread_id
                  AND json_extract(rewind.event, '$.type') = 'conversation-rewound'
                  AND rewound.value = conversation_events.run_id)`;

              yield* sql`DELETE FROM conversation_events
                WHERE json_extract(event, '$.type') = 'conversation-rewound'`;

              yield* sql`UPDATE conversation_events SET event = json_remove(event, '$.plan')
                WHERE json_extract(event, '$.type') = 'approval-requested'
                  AND json_type(event, '$.plan') IS NOT NULL`;

              yield* sql`DROP INDEX IF EXISTS agent_accounts_default`;

              const dropped = [
                ["threads", ["fast_mode", "plan_mode"]],
                ["conversation_runs", ["checkpoint"]],
                ["agent_accounts", ["config_directory"]],
                [
                  "agent_account_settings",
                  ["binary_path", "launch_arguments", "auto_compact_window"],
                ],
              ] as const;

              for (const [table, columns] of dropped) {
                const present = (yield* sql<{
                  name: string;
                }>`SELECT name FROM pragma_table_info(${table})`).map((column) => column.name);

                for (const column of columns)
                  if (present.includes(column))
                    yield* sql.unsafe(`ALTER TABLE ${table} DROP COLUMN ${column}`);
              }

              yield* sql`CREATE UNIQUE INDEX agent_accounts_default ON agent_accounts(harness_id)`;

              yield* sql`PRAGMA user_version = 12`;
            }

            const harnessTables = (yield* sql<{ name: string }>`SELECT name FROM sqlite_master
              WHERE type = 'table' AND name IN ('harness_settings', 'harness_models')`).map(
              (table) => table.name,
            );

            if (harnessTables.includes("harness_models"))
              yield* sql`INSERT OR IGNORE INTO agent_account_models
                (agent_account_id, model_id, position, name, custom, favorite, enabled)
                SELECT agent_accounts.id, harness_models.model_id, harness_models.position, harness_models.name,
                  harness_models.custom, harness_models.favorite, harness_models.enabled
                FROM harness_models JOIN agent_accounts ON agent_accounts.harness_id = harness_models.harness_id`;

            yield* sql`DROP TABLE IF EXISTS harness_settings`;
            yield* sql`DROP TABLE IF EXISTS harness_models`;

            yield* sql`DROP TABLE IF EXISTS forge_preferences`;

            yield* sql`INSERT OR IGNORE INTO machine (singleton, id) VALUES (1, ${randomUUID()})`;
            const violations = yield* sql`PRAGMA foreign_key_check`;

            if (violations.length)
              return yield* Effect.fail(
                new Error("Database migration violated workspace ownership"),
              );
          }),
        )
        .pipe(Effect.ensuring(sql`PRAGMA foreign_keys = ON`.pipe(Effect.orDie)));
    }),
  );

  if (Exit.isFailure(migration)) {
    await runtime.dispose();

    throw Cause.squash(migration.cause);
  }

  const insertRepository = (projectId: string, repository: RepositoryLocation) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO repositories (id, project_id, name, repository_path, git_directory, remote_url, provider, owner, avatar_url)
      VALUES (${randomUUID()}, ${projectId}, ${repository.name}, ${repository.repositoryPath}, ${repository.gitDirectory},
        ${repository.remoteUrl}, ${repository.provider}, ${repository.owner}, ${repository.avatarUrl})
      ON CONFLICT(project_id, git_directory) DO NOTHING`;
    });

  const saveWorkspaces = (thread: Thread) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      for (const workspace of thread.workspaces)
        yield* sql`INSERT INTO thread_workspaces (thread_id, project_id, repository_id, branch, workspace_path)
        VALUES (${thread.id}, ${thread.projectId}, ${workspace.repositoryId}, ${workspace.branch}, ${workspace.workspacePath})`;
    });

  const insertConversationEvent = (input: ConversationEventInput) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [run] = yield* sql<{
        status: string;
        parentRunId: string | null;
      }>`SELECT status, parent_run_id AS parentRunId FROM conversation_runs
      WHERE id = ${input.runId} AND thread_id = ${input.threadId}`;

      if (!run || !["preparing", "running", "awaiting-approval"].includes(run.status))
        return yield* Effect.fail(new Error("Invalid conversation event transition"));

      const [last] = yield* sql<{ sequence: number }>`SELECT COALESCE(MAX(sequence), 0) AS sequence
      FROM conversation_events WHERE thread_id = ${input.threadId}`;

      const event = Schema.decodeUnknownSync(ConversationEvent)({
        ...input,
        sequence: (last?.sequence ?? 0) + 1,
        createdAt: new Date().toISOString(),
      });

      yield* sql`INSERT INTO conversation_events (thread_id, run_id, sequence, event)
      VALUES (${event.threadId}, ${event.runId}, ${event.sequence}, ${JSON.stringify(event)})`;

      if (event.type === "run-status") {
        yield* sql`UPDATE conversation_runs SET status = ${event.status} WHERE id = ${event.runId}`;

        if (
          run.parentRunId === null &&
          !["preparing", "running", "awaiting-approval"].includes(event.status)
        )
          yield* sql`UPDATE threads SET last_activity_at = ${event.createdAt} WHERE id = ${event.threadId}`;
      }

      return event;
    });

  const insertUserMessage = (
    threadId: string,
    runId: string,
    prompt: string,
    requested: ConversationRunContext,
  ) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const attachments: MessageAttachment[] = [];

      for (const attachmentId of requested.attachmentIds) {
        const [row] = yield* sql<{
          id: string;
          name: string;
          mediaType: string;
          size: number;
        }>`SELECT id, name, media_type AS mediaType, size FROM attachments
        WHERE id = ${attachmentId} AND thread_id IS NULL`;

        if (!row) return yield* Effect.fail(new AttachmentUnavailableError());
        yield* sql`UPDATE attachments SET thread_id = ${threadId} WHERE id = ${attachmentId}`;
        attachments.push(Schema.decodeUnknownSync(MessageAttachment)(row));
      }

      const context: MessageContext = { mentions: requested.mentions, attachments };
      const messageId = randomUUID();
      const events: ConversationEvent[] = [];

      for (const event of [
        context.mentions.length || context.attachments.length
          ? { type: "message-start" as const, messageId, role: "user" as const, context }
          : { type: "message-start" as const, messageId, role: "user" as const },
        { type: "message-delta" as const, messageId, text: prompt },
        { type: "message-end" as const, messageId },
      ])
        events.push(yield* insertConversationEvent({ ...event, threadId, runId }));

      return events;
    });

  const readAgentAccountSettings = (agentAccountIds: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const runtimes = yield* sql<{
        agentAccountId: string;
        defaultModel: string | null;
        defaultEffort: string | null;
        titleModel: string | null;
      }>`SELECT agent_account_id AS agentAccountId, default_model AS defaultModel,
          default_effort AS defaultEffort, title_model AS titleModel
        FROM agent_account_settings`;

      const models = yield* sql<{
        agentAccountId: string;
        id: string;
        name: string | null;
        custom: number;
        favorite: number;
        enabled: number;
      }>`SELECT agent_account_id AS agentAccountId, model_id AS id, name, custom, favorite, enabled
        FROM agent_account_models ORDER BY agent_account_id, position`;

      return Schema.decodeUnknownSync(Schema.Array(AgentAccountSettings))(
        agentAccountIds.map((agentAccountId) => {
          const row = runtimes.find((item) => item.agentAccountId === agentAccountId);

          return {
            agentAccountId,
            defaultModel: row?.defaultModel ?? null,
            defaultEffort: row?.defaultEffort ?? null,
            titleModel: row?.titleModel ?? null,
            models: models
              .filter((model) => model.agentAccountId === agentAccountId)
              .map((model) => ({
                id: model.id,
                name: model.name,
                custom: model.custom === 1,
                favorite: model.favorite === 1,
                enabled: model.enabled === 1,
              })),
          };
        }),
      );
    });

  const readMachine = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const [machine] = yield* sql<{
      id: string;
      name: string | null;
    }>`SELECT id, name FROM machine WHERE singleton = 1`;

    return Schema.decodeUnknownSync(Machine)({
      id: machine?.id,
      name: machine?.name ?? (hostname().trim().slice(0, 64).trim() || "This computer"),
      platform: process.platform,
    });
  });

  const claimingBotName = <A, R>(effect: Effect.Effect<A, SqlError.SqlError, R>) =>
    effect.pipe(
      Effect.catchReason("SqlError", "UniqueViolation", (reason) =>
        Effect.fail(
          reason.constraint.includes("bots_active_name")
            ? new BotNameTakenError()
            : new SqlError.SqlError({ reason }),
        ),
      ),
    );

  const readBots = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql<BotRow>`SELECT ${sql.unsafe(botColumns)} FROM bots
      WHERE archived_at IS NULL ORDER BY position, id`;

    return rows.map((row) => decodeBot(row));
  });

  const readBot = (botId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [row] =
        yield* sql<BotRow>`SELECT ${sql.unsafe(botColumns)} FROM bots WHERE id = ${botId}`;

      return row ? decodeBot(row) : null;
    });

  return {
    machine: () => runtime.runPromise(readMachine),
    renameMachine: (name) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`UPDATE machine SET name = ${name.trim()} WHERE singleton = 1`;
        }),
      ),
    snapshot: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const machine = yield* readMachine;
          const projects = yield* sql<{
            id: string;
            name: string;
            image: string | null;
            archivedAt: string | null;
          }>`SELECT id, name, image, archived_at AS archivedAt FROM projects ORDER BY name, id`;

          const rows =
            yield* sql`SELECT id, project_id AS projectId, name, repository_path AS repositoryPath,
        remote_url AS remoteUrl, provider, owner, avatar_url AS avatarUrl,
        base_branch AS baseBranch FROM repositories ORDER BY name, id`;

          const repositories = Schema.decodeUnknownSync(Schema.Array(StoredRepository))(rows);
          const byProject = new Map<string, Repository[]>();

          for (const repository of repositories) {
            const items = byProject.get(repository.projectId);

            if (items) items.push(repository);
            else byProject.set(repository.projectId, [repository]);
          }

          const [navigation] =
            yield* sql`SELECT project_id AS lastProjectId, thread_id AS lastThreadId FROM navigation WHERE singleton = 1`;

          const disabledForgeHosts =
            yield* sql`SELECT provider, hostname FROM disabled_forge_hosts ORDER BY provider, hostname`;

          const [rephrase] = yield* sql<{
            settings: string;
          }>`SELECT settings FROM rephrase_settings WHERE singleton = 1`;

          const [conversation] = yield* sql<{
            settings: string;
          }>`SELECT settings FROM conversation_settings WHERE singleton = 1`;

          const agentAccounts = yield* sql<{
            id: string;
            harnessId: string;
            name: string;
            enabled: number;
          }>`SELECT id, harness_id AS harnessId, name, enabled FROM agent_accounts ORDER BY name, id`;

          const threads = yield* sql<{
            id: string;
            projectId: string;
            name: string;
            mode: string;
            harnessId: string | null;
            agentAccountId: string | null;
            model: string | null;
            effort: string | null;
            approvalMode: string;
            layout: string;
            lastActivityAt: string;
            lastReadAt: string | null;
            archivedAt: string | null;
          }>`
            SELECT id, project_id AS projectId, name, mode, harness_id AS harnessId,
              agent_account_id AS agentAccountId, model, effort, approval_mode AS approvalMode,
              layout_json AS layout, last_activity_at AS lastActivityAt,
              last_read_at AS lastReadAt, archived_at AS archivedAt
            FROM threads ORDER BY name, id`;

          const workspaces = yield* sql<{
            threadId: string;
            repositoryId: string;
            branch: string | null;
            workspacePath: string;
          }>`
            SELECT thread_id AS threadId, repository_id AS repositoryId, branch, workspace_path AS workspacePath
            FROM thread_workspaces ORDER BY thread_id, repository_id`;

          const byThread = new Map<string, ThreadWorkspace[]>();

          for (const { threadId, ...workspace } of workspaces) {
            const items = byThread.get(threadId) ?? [];
            items.push(workspace);
            byThread.set(threadId, items);
          }

          const sessions =
            yield* sql`SELECT id, thread_id AS threadId, repository_id AS repositoryId, kind,
            execution_id AS executionId, status, exit_code AS exitCode FROM sessions ORDER BY rowid`;

          const diffSessions = yield* sql<{
            id: string;
            threadId: string;
            repositoryId: string;
            path: string | null;
            staged: number;
          }>`SELECT id, thread_id AS threadId, repository_id AS repositoryId, path, staged
            FROM diff_sessions ORDER BY rowid`;

          const drafts = yield* sql<{
            id: string;
            projectId: string;
            title: string;
            body: string;
            createdAt: string;
            updatedAt: string;
            launchedThreadId: string | null;
            launchedAt: string | null;
          }>`SELECT id, project_id AS projectId, title, body,
              created_at AS createdAt, updated_at AS updatedAt,
              launched_thread_id AS launchedThreadId, launched_at AS launchedAt
            FROM drafts ORDER BY created_at DESC, id`;

          const [brigade] = yield* sql<{
            defaultBotId: string | null;
          }>`SELECT default_bot_id AS defaultBotId FROM brigade_settings WHERE singleton = 1`;

          return {
            bots: yield* readBots,
            defaultBotId: brigade?.defaultBotId ?? null,
            drafts: Schema.decodeUnknownSync(Schema.Array(Draft))(drafts),
            machine,
            agentAccounts: Schema.decodeUnknownSync(Schema.Array(AgentAccount))(
              agentAccounts.map((account) => ({ ...account, enabled: account.enabled === 1 })),
            ),
            threads: Schema.decodeUnknownSync(Schema.Array(Thread))(
              threads.map(({ layout, ...thread }) => ({
                ...thread,
                workspaces: byThread.get(thread.id) ?? [],
                layout: Schema.decodeUnknownSync(Schema.fromJsonString(ThreadLayout))(layout),
              })),
            ),
            sessions: Schema.decodeUnknownSync(Schema.Array(Session))([
              ...sessions,
              ...diffSessions.map(({ path, staged, ...session }) => ({
                ...session,
                kind: "diff",
                file: path === null ? null : { path, staged: staged === 1 },
              })),
            ]),
            projects: Schema.decodeUnknownSync(Schema.Array(Project))(
              projects.map((project) => ({
                ...project,
                repositories: byProject.get(project.id) ?? [],
              })),
            ),
            ...Schema.decodeUnknownSync(
              Schema.Struct({
                lastProjectId: Schema.NullOr(ProjectId),
                lastThreadId: Schema.NullOr(ThreadId),
              }),
            )(navigation),
            disabledForgeHosts: Schema.decodeUnknownSync(Schema.Array(ForgeHost))(
              disabledForgeHosts,
            ),
            agentAccountSettings: yield* readAgentAccountSettings(
              agentAccounts.map((account) => account.id),
            ),
            rephraseSettings: rephrase
              ? Schema.decodeUnknownOption(Schema.fromJsonString(RephraseSettings))(
                  rephrase.settings,
                ).pipe(Option.getOrElse(() => defaultRephraseSettings))
              : defaultRephraseSettings,
            conversationSettings: conversation
              ? Schema.decodeUnknownOption(Schema.fromJsonString(ConversationSettings))(
                  conversation.settings,
                ).pipe(Option.getOrElse(() => defaultConversationSettings))
              : defaultConversationSettings,
          };
        }),
      ),
    agentAccountSettings: (agentAccountId) =>
      runtime.runPromise(
        readAgentAccountSettings([agentAccountId]).pipe(Effect.map(([settings]) => settings!)),
      ),
    setRephraseSettings: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const settings = Schema.encodeSync(Schema.fromJsonString(RephraseSettings))(
            Schema.decodeUnknownSync(RephraseSettings)(input),
          );

          yield* sql`INSERT INTO rephrase_settings (singleton, settings) VALUES (1, ${settings})
            ON CONFLICT(singleton) DO UPDATE SET settings = excluded.settings`;
        }),
      ),
    setConversationSettings: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const settings = Schema.encodeSync(Schema.fromJsonString(ConversationSettings))(
            Schema.decodeUnknownSync(ConversationSettings)(input),
          );

          yield* sql`INSERT INTO conversation_settings (singleton, settings) VALUES (1, ${settings})
            ON CONFLICT(singleton) DO UPDATE SET settings = excluded.settings`;
        }),
      ),
    setAgentAccountDefault: (agentAccountId, model, effort) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`INSERT INTO agent_account_settings (agent_account_id, default_model, default_effort)
            SELECT id, ${model}, ${effort} FROM agent_accounts WHERE id = ${agentAccountId}
            ON CONFLICT(agent_account_id) DO UPDATE SET default_model = excluded.default_model,
              default_effort = excluded.default_effort
            RETURNING agent_account_id`;

          return rows.length !== 0;
        }),
      ),
    setAgentAccountTitleModel: (agentAccountId, model) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`INSERT INTO agent_account_settings (agent_account_id, title_model)
            SELECT id, ${model} FROM agent_accounts WHERE id = ${agentAccountId}
            ON CONFLICT(agent_account_id) DO UPDATE SET title_model = excluded.title_model
            RETURNING agent_account_id`;

          return rows.length !== 0;
        }),
      ),
    setAgentAccountModels: (agentAccountId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const { models } = Schema.decodeUnknownSync(AgentAccountSettings)({
            agentAccountId,
            models: input,
            defaultModel: null,
            defaultEffort: null,
            titleModel: null,
          });

          if (new Set(models.map((model) => model.id)).size !== models.length)
            return yield* Effect.fail(new Error("Model identifiers must be unique per account"));

          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [account] =
                yield* sql`SELECT id FROM agent_accounts WHERE id = ${agentAccountId}`;

              if (!account) return false;

              yield* sql`DELETE FROM agent_account_models WHERE agent_account_id = ${agentAccountId}`;

              for (const [position, model] of models.entries())
                yield* sql`INSERT INTO agent_account_models
                  (agent_account_id, model_id, position, name, custom, favorite, enabled)
                  VALUES (${agentAccountId}, ${model.id}, ${position}, ${model.custom ? model.name : null},
                    ${model.custom ? 1 : 0}, ${model.favorite ? 1 : 0}, ${model.enabled ? 1 : 0})`;

              return true;
            }),
          );
        }),
      ),
    renameAgentAccount: (id, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const name = yield* Effect.try({
            try: () => Schema.decodeUnknownSync(AgentAccount.fields.name)(input.trim()),
            catch: () => new Error("Agent account name must be nonblank and at most 64 characters"),
          });

          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE agent_accounts SET name = ${name}
            WHERE id = ${id} AND NOT EXISTS (
              SELECT 1 FROM agent_accounts AS other
              WHERE other.harness_id = agent_accounts.harness_id AND other.name = ${name}
                AND other.id <> ${id}
            ) RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    setAgentAccountEnabled: (id, enabled) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE agent_accounts SET enabled = ${enabled ? 1 : 0}
            WHERE id = ${id} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    piCredential: (agentAccountId, providerId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            type: string;
            sealed: string;
          }>`SELECT type, sealed FROM pi_credentials
            WHERE agent_account_id = ${agentAccountId} AND provider_id = ${providerId}`;

          return row
            ? {
                agentAccountId,
                providerId,
                type: Schema.decodeUnknownSync(PiCredentialTypeSchema)(row.type),
                sealed: row.sealed,
              }
            : null;
        }),
      ),
    piCredentialTypes: (agentAccountId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{
            providerId: string;
            type: string;
          }>`SELECT provider_id AS providerId, type FROM pi_credentials
            WHERE agent_account_id = ${agentAccountId} ORDER BY provider_id`;

          return rows.map((row) => ({
            agentAccountId,
            providerId: row.providerId,
            type: Schema.decodeUnknownSync(PiCredentialTypeSchema)(row.type),
          }));
        }),
      ),
    savePiCredential: (credential) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`INSERT INTO pi_credentials
            (agent_account_id, provider_id, type, sealed, updated_at)
            SELECT id, ${credential.providerId}, ${credential.type}, ${credential.sealed},
              ${new Date().toISOString()}
            FROM agent_accounts WHERE id = ${credential.agentAccountId}
            ON CONFLICT(agent_account_id, provider_id) DO UPDATE SET type = excluded.type,
              sealed = excluded.sealed, updated_at = excluded.updated_at
            RETURNING provider_id`;

          return rows.length !== 0;
        }),
      ),
    deletePiCredential: (agentAccountId, providerId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`DELETE FROM pi_credentials
            WHERE agent_account_id = ${agentAccountId} AND provider_id = ${providerId}`;
        }),
      ),
    hasSealedSecrets: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql`SELECT 1 FROM pi_credentials
            UNION ALL SELECT 1 FROM mcp_servers WHERE secrets_sealed IS NOT NULL
            UNION ALL SELECT 1 FROM mcp_oauth_credentials LIMIT 1`;

          return row !== undefined;
        }),
      ),
    mcpServers: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<McpServerRow>`SELECT ${sql.unsafe(mcpServerColumns)}
            FROM mcp_servers ORDER BY lower(name), name`;

          return rows.map(storedMcpServer);
        }),
      ),
    mcpServer: (name) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<McpServerRow>`SELECT ${sql.unsafe(mcpServerColumns)}
            FROM mcp_servers WHERE name = ${name}`;

          return row ? storedMcpServer(row) : null;
        }),
      ),
    createMcpServer: ({ settings, sealed }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`INSERT INTO mcp_servers
            (name, namespace, description, transport_json, secrets_sealed, enabled, exposure, created_at)
            VALUES (${settings.name}, ${settings.name.replaceAll("-", "_")}, ${settings.description},
              ${JSON.stringify(settings.transport)}, ${sealed}, ${settings.enabled ? 1 : 0},
              ${settings.exposure}, ${settings.createdAt})
            ON CONFLICT DO NOTHING RETURNING name`;

          return rows.length !== 0;
        }),
      ),
    updateMcpServer: ({ settings, sealed }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const rows = yield* sql`UPDATE mcp_servers SET description = ${settings.description},
                transport_json = ${JSON.stringify(settings.transport)}, secrets_sealed = ${sealed},
                enabled = ${settings.enabled ? 1 : 0}, exposure = ${settings.exposure}
                WHERE name = ${settings.name} RETURNING name`;

              // SAFETY: OAuth state belongs to a server name and URL; another URL or a stdio server never reuses it.
              yield* sql`DELETE FROM mcp_oauth_credentials WHERE server_name = ${settings.name}
                AND server_url IS NOT ${settings.transport.type === "http" ? settings.transport.url : null}`;

              return rows.length !== 0;
            }),
          );
        }),
      ),
    setMcpServerEnabled: (name, enabled) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE mcp_servers SET enabled = ${enabled ? 1 : 0}
            WHERE name = ${name} RETURNING name`;

          return rows.length !== 0;
        }),
      ),
    removeMcpServer: (name) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`DELETE FROM mcp_servers WHERE name = ${name} RETURNING name`;

          return rows.length !== 0;
        }),
      ),
    mcpOAuthCredentials: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql<StoredMcpOAuthCredential>`SELECT server_name AS serverName,
            server_url AS serverUrl, sealed FROM mcp_oauth_credentials`;
        }),
      ),
    saveMcpOAuthCredential: (credential) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`INSERT INTO mcp_oauth_credentials
            (server_name, server_url, sealed, updated_at)
            SELECT name, ${credential.serverUrl}, ${credential.sealed}, ${new Date().toISOString()}
            FROM mcp_servers WHERE name = ${credential.serverName}
            ON CONFLICT(server_name) DO UPDATE SET server_url = excluded.server_url,
              sealed = excluded.sealed, updated_at = excluded.updated_at
            RETURNING server_name`;

          return rows.length !== 0;
        }),
      ),
    deleteMcpOAuthCredential: (serverName) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`DELETE FROM mcp_oauth_credentials WHERE server_name = ${serverName}`;
        }),
      ),
    piExtensions: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ path: string; enabled: number }>`SELECT path, enabled
            FROM pi_extensions ORDER BY path`;

          return rows.map(({ path, enabled }) => ({ path, enabled: enabled !== 0 }));
        }),
      ),
    setPiExtensionEnabled: (path, enabled) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT INTO pi_extensions (path, enabled, updated_at)
            VALUES (${path}, ${enabled ? 1 : 0}, ${new Date().toISOString()})
            ON CONFLICT(path) DO UPDATE SET enabled = excluded.enabled,
              updated_at = excluded.updated_at`;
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
    relocateRepository: (projectId, repositoryId, repository) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const duplicates = yield* sql`SELECT id FROM repositories
                WHERE project_id = ${projectId} AND git_directory = ${repository.gitDirectory}
                  AND id != ${repositoryId}`;

              if (duplicates.length > 0) return "duplicate" as const;
              const rows = yield* sql`UPDATE repositories SET name = ${repository.name},
                  repository_path = ${repository.repositoryPath},
                  git_directory = ${repository.gitDirectory}, remote_url = ${repository.remoteUrl},
                  provider = ${repository.provider}, owner = ${repository.owner},
                  avatar_url = ${repository.avatarUrl}
                WHERE id = ${repositoryId} AND project_id = ${projectId} RETURNING id`;

              return rows.length === 0 ? ("missing" as const) : ("relocated" as const);
            }),
          );
        }),
      ),
    setRepositoryBaseBranch: (projectId, repositoryId, branch) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE repositories SET base_branch = ${branch}
            WHERE id = ${repositoryId} AND project_id = ${projectId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    setProjectImage: (projectId, image) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`UPDATE projects SET image = ${image} WHERE id = ${projectId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    setProjectArchived: (projectId, archived) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = archived
            ? yield* sql`UPDATE projects SET archived_at = COALESCE(archived_at, ${new Date().toISOString()})
                WHERE id = ${projectId} RETURNING id`
            : yield* sql`UPDATE projects SET archived_at = NULL WHERE id = ${projectId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    deleteProject: (projectId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const projects = yield* sql`SELECT id FROM projects WHERE id = ${projectId}`;

              if (projects.length === 0) return { status: "missing" as const };
              const threads = sql<{
                id: string;
              }>`SELECT id FROM threads WHERE project_id = ${projectId}`;

              const busy = yield* sql`SELECT 1 FROM conversation_runs
                WHERE thread_id IN (${threads})
                  AND status IN ('preparing', 'running', 'awaiting-approval')
                UNION ALL SELECT 1 FROM sessions
                WHERE thread_id IN (${threads}) AND status = 'running' LIMIT 1`;

              if (busy.length > 0) return { status: "busy" as const };
              const threadIds = (yield* threads).map((row) => row.id);
              const attachmentIds = (yield* sql<{ id: string }>`SELECT id FROM attachments
                WHERE thread_id IN (${threads})`).map((row) => row.id);

              yield* sql`UPDATE navigation SET project_id = NULL, thread_id = NULL
                WHERE project_id = ${projectId} OR thread_id IN (${threads})`;

              yield* sql`DELETE FROM terminal_events WHERE session_id IN (
                SELECT id FROM sessions WHERE thread_id IN (${threads}))`;

              yield* sql`DELETE FROM sessions WHERE thread_id IN (${threads})`;
              yield* sql`DELETE FROM diff_sessions WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM conversation_events WHERE thread_id IN (${threads})`;
              yield* sql`DELETE FROM conversation_runs WHERE thread_id IN (${threads})`;
              yield* sql`DELETE FROM attachments WHERE thread_id IN (${threads})`;
              yield* sql`DELETE FROM thread_workspaces WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM drafts WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM threads WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM repositories WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM projects WHERE id = ${projectId}`;

              return { status: "deleted" as const, threadIds, attachmentIds };
            }),
          );
        }),
      ),
    updateThread: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const thread = Schema.decodeUnknownSync(Thread)(input);
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const [existing] =
                yield* sql`SELECT id FROM threads WHERE id = ${thread.id} AND project_id = ${thread.projectId}`;

              if (!existing)
                return yield* Effect.fail(new Error("Thread no longer belongs to this Project"));

              yield* sql`UPDATE threads SET name = ${thread.name}
                WHERE id = ${thread.id} AND name = ${defaultThreadName}`;

              yield* sql`DELETE FROM thread_workspaces WHERE thread_id = ${thread.id}`;
              yield* saveWorkspaces(thread);
            }),
          );
        }),
      ),
    renameThread: (threadId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const name = yield* Effect.try({
            try: () => Schema.decodeUnknownSync(Thread.fields.name)(input.trim()),
            catch: () => new Error("Thread name must be nonblank"),
          });

          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`UPDATE threads SET name = ${name} WHERE id = ${threadId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    nameThread: (threadId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const name = yield* Effect.try({
            try: () => Schema.decodeUnknownSync(Thread.fields.name)(input.trim()),
            catch: () => new Error("Thread name must be nonblank"),
          });

          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE threads SET name = ${name}
            WHERE id = ${threadId} AND name = ${defaultThreadName} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    setThreadArchived: (threadId, archived) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const rows = archived
                ? yield* sql`UPDATE threads SET archived_at = COALESCE(archived_at, ${new Date().toISOString()})
                    WHERE id = ${threadId} RETURNING id`
                : yield* sql`UPDATE threads SET archived_at = NULL WHERE id = ${threadId} RETURNING id`;

              if (archived)
                yield* sql`UPDATE navigation SET thread_id = NULL
                  WHERE singleton = 1 AND thread_id = ${threadId}`;

              return rows.length !== 0;
            }),
          );
        }),
      ),
    deleteThreads: (candidates, scope) =>
      runtime.runPromise(
        Effect.gen(function* () {
          if (candidates.length === 0) return { threadIds: [], attachmentIds: [] };
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const threadIds = (yield* sql<{ id: string }>`SELECT id FROM threads
                WHERE id IN ${sql.in(candidates)}
                  AND (${scope} = 'any' OR archived_at IS NOT NULL)
                  AND id NOT IN (SELECT thread_id FROM conversation_runs
                    WHERE status IN ('preparing', 'running', 'awaiting-approval'))
                  AND id NOT IN (SELECT thread_id FROM sessions WHERE status = 'running')`).map(
                (row) => row.id,
              );

              if (threadIds.length === 0) return { threadIds, attachmentIds: [] };
              const threads = sql.in(threadIds);
              const attachmentIds = (yield* sql<{ id: string }>`SELECT id FROM attachments
                WHERE thread_id IN ${threads}`).map((row) => row.id);

              yield* sql`UPDATE navigation SET thread_id = NULL WHERE thread_id IN ${threads}`;
              yield* sql`DELETE FROM terminal_events WHERE session_id IN (
                SELECT id FROM sessions WHERE thread_id IN ${threads})`;

              yield* sql`DELETE FROM sessions WHERE thread_id IN ${threads}`;
              yield* sql`DELETE FROM diff_sessions WHERE thread_id IN ${threads}`;
              yield* sql`DELETE FROM conversation_events WHERE thread_id IN ${threads}`;
              yield* sql`DELETE FROM conversation_runs WHERE thread_id IN ${threads}`;
              yield* sql`DELETE FROM attachments WHERE thread_id IN ${threads}`;
              yield* sql`DELETE FROM thread_workspaces WHERE thread_id IN ${threads}`;
              yield* sql`UPDATE drafts SET launched_thread_id = NULL
                WHERE launched_thread_id IN ${threads}`;

              yield* sql`DELETE FROM threads WHERE id IN ${threads}`;

              return { threadIds, attachmentIds };
            }),
          );
        }),
      ),
    setThreadRead: (threadId, read) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = read
            ? yield* sql`UPDATE threads SET last_read_at = last_activity_at WHERE id = ${threadId} RETURNING id`
            : yield* sql`UPDATE threads SET last_read_at = NULL WHERE id = ${threadId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    createDraft: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const draft = decodeDraftContent(input);
          const sql = yield* SqlClient.SqlClient;
          const id = randomUUID();
          const now = new Date().toISOString();
          const rows = yield* sql`INSERT INTO drafts
            (id, project_id, title, body, created_at, updated_at)
            SELECT ${id}, id, ${draft.title}, ${draft.body}, ${now}, ${now}
            FROM projects WHERE id = ${input.projectId} AND archived_at IS NULL
            RETURNING id`;

          return rows.length === 0 ? null : id;
        }),
      ),
    updateDraft: (draftId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const draft = decodeDraftContent(input);
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE drafts SET title = ${draft.title}, body = ${draft.body},
              updated_at = ${new Date().toISOString()}
            WHERE id = ${draftId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    deleteDraft: (draftId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`DELETE FROM drafts WHERE id = ${draftId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    markDraftLaunched: (draftId, threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE drafts SET launched_thread_id = threads.id,
              launched_at = ${new Date().toISOString()}
            FROM threads
            WHERE drafts.id = ${draftId} AND threads.id = ${threadId}
              AND threads.project_id = drafts.project_id
            RETURNING drafts.id`;

          return rows.length !== 0;
        }),
      ),
    beginConversationRun: (input, runId, prompt, create, requested) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const thread = Schema.decodeUnknownSync(Thread)(input);
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              Effect.gen(function* () {
                const [account] = yield* sql<{ enabled: number }>`SELECT enabled FROM agent_accounts
              WHERE id = ${thread.agentAccountId} AND harness_id = ${thread.harnessId}`;

                if (!account)
                  return yield* Effect.fail(
                    new Error("The Thread's account is missing or belongs to another harness"),
                  );

                if (account.enabled !== 1)
                  return yield* Effect.fail(new AgentAccountDisabledError());

                if (create) {
                  yield* sql`INSERT INTO threads
                (id, project_id, name, mode, harness_id, agent_account_id, model, effort, approval_mode, layout_json,
                  last_activity_at, last_read_at, archived_at)
              VALUES (${thread.id}, ${thread.projectId}, ${thread.name}, ${thread.mode}, ${thread.harnessId},
                ${thread.agentAccountId}, ${thread.model}, ${thread.effort}, ${thread.approvalMode},
                ${JSON.stringify(thread.layout)}, ${thread.lastActivityAt}, ${thread.lastReadAt},
                ${thread.archivedAt})`;

                  yield* saveWorkspaces(thread);
                } else {
                  const [existing] = yield* sql<{
                    projectId: string;
                    harnessId: string | null;
                    agentAccountId: string | null;
                  }>`SELECT project_id AS projectId, harness_id AS harnessId, agent_account_id AS agentAccountId
                FROM threads WHERE id = ${thread.id}`;

                  if (
                    !existing ||
                    existing.projectId !== thread.projectId ||
                    existing.harnessId !== thread.harnessId ||
                    existing.agentAccountId !== thread.agentAccountId
                  )
                    return yield* Effect.fail(
                      new Error("Thread no longer belongs to this Project, harness or account"),
                    );

                  const now = new Date().toISOString();

                  yield* sql`UPDATE threads SET model = ${thread.model}, effort = ${thread.effort},
                    approval_mode = ${thread.approvalMode},
                    last_activity_at = ${now}, last_read_at = ${now}
                    WHERE id = ${thread.id}`;
                }

                yield* sql`INSERT INTO conversation_runs (id, thread_id, status) VALUES (${runId}, ${thread.id}, 'preparing')`;

                return [
                  ...(yield* insertUserMessage(thread.id, runId, prompt, requested)),
                  yield* insertConversationEvent({
                    type: "run-status",
                    status: "preparing",
                    message: "Preparing Project context…",
                    threadId: thread.id,
                    runId,
                  }),
                ];
              }),
            );
          }),
        )
        .then(
          Exit.match({
            onSuccess: (events) => events,
            onFailure: (cause) => Promise.reject(Cause.squash(cause)),
          }),
        ),
    appendUserMessage: (threadId, runId, prompt, requested) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              insertUserMessage(threadId, runId, prompt, requested),
            );
          }),
        )
        .then(
          Exit.match({
            onSuccess: (events) => events,
            onFailure: (cause) => Promise.reject(Cause.squash(cause)),
          }),
        ),
    stageAttachment: (attachment, threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const staged = Schema.decodeUnknownSync(MessageAttachment)(attachment);

          yield* sql`INSERT INTO attachments (id, thread_id, name, media_type, size, created_at)
          VALUES (${staged.id}, ${threadId ?? null}, ${staged.name}, ${staged.mediaType}, ${staged.size}, ${new Date().toISOString()})`;
        }),
      ),
    stagedAttachment: (attachmentId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            id: string;
            name: string;
            mediaType: string;
            size: number;
          }>`SELECT id, name, media_type AS mediaType, size FROM attachments
          WHERE id = ${attachmentId} AND thread_id IS NULL`;

          return row ? Schema.decodeUnknownSync(MessageAttachment)(row) : null;
        }),
      ),
    threadAttachment: (threadId, attachmentId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            id: string;
            name: string;
            mediaType: string;
            size: number;
          }>`SELECT id, name, media_type AS mediaType, size FROM attachments
          WHERE id = ${attachmentId} AND thread_id = ${threadId}`;

          return row ? Schema.decodeUnknownSync(MessageAttachment)(row) : null;
        }),
      ),
    discardUnsentAttachments: (stagedBefore, storedIds) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM attachments
              WHERE thread_id IS NULL AND created_at < ${stagedBefore.toISOString()}`;

              const known = new Set(
                (yield* sql<{ id: string }>`SELECT id FROM attachments`).map((row) => row.id),
              );

              return storedIds.filter((id) => !known.has(id));
            }),
          );
        }),
      ),
    appendConversationEvent: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(insertConversationEvent(input));
        }),
      ),
    beginChildRun: (threadId, parentRunId, runId, task, tools) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [parent] = yield* sql<{ status: string }>`SELECT status FROM conversation_runs
              WHERE id = ${parentRunId} AND thread_id = ${threadId} AND parent_run_id IS NULL`;

              if (!parent || !["running", "awaiting-approval"].includes(parent.status))
                return yield* Effect.fail(new Error("The delegating run is no longer active"));

              yield* sql`INSERT INTO conversation_runs (id, thread_id, status, parent_run_id)
              VALUES (${runId}, ${threadId}, 'running', ${parentRunId})`;

              return [
                yield* insertConversationEvent({
                  threadId,
                  runId,
                  type: "run-started",
                  parentRunId,
                  task,
                  tools: [...tools],
                }),
                yield* insertConversationEvent({
                  threadId,
                  runId,
                  type: "run-status",
                  status: "running",
                  message: null,
                }),
              ];
            }),
          );
        }),
      ),
    conversationReplay: (threadId, after) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [thread] = yield* sql`SELECT id FROM threads WHERE id = ${threadId}`;

              if (!thread) return yield* Effect.fail(new Error("Thread no longer exists"));
              const [last] = yield* sql<{
                sequence: number;
              }>`SELECT COALESCE(MAX(sequence), 0) AS sequence FROM conversation_events WHERE thread_id = ${threadId}`;

              const watermark = last?.sequence ?? 0;

              if (!Number.isSafeInteger(after) || after < 0 || after > watermark)
                return yield* Effect.fail(new Error("Invalid conversation replay cursor"));

              const rows = yield* sql<{ event: string }>`SELECT event FROM conversation_events
          WHERE thread_id = ${threadId} AND sequence > ${after} ORDER BY sequence LIMIT 128`;

              const events = rows.map((row) =>
                Schema.decodeUnknownSync(Schema.fromJsonString(ConversationEvent))(row.event),
              );

              return { events, cursor: events.at(-1)?.sequence ?? after, watermark };
            }),
          );
        }),
      ),
    conversationSession: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [thread] = yield* sql<{
            sessionId: string | null;
            cwd: string | null;
          }>`SELECT json_extract(resume_token, '$.value') AS sessionId,
            json_extract(resume_token, '$.cwd') AS cwd
            FROM threads WHERE id = ${threadId}`;

          if (!thread) return yield* Effect.fail(new Error("Thread no longer exists"));
          return thread.sessionId ? { sessionId: thread.sessionId, cwd: thread.cwd } : null;
        }),
      ),
    setConversationSession: (threadId, sessionId, cwd) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`UPDATE threads SET resume_token = json_object(
              'engine', harness_id, 'value', ${sessionId}, 'cwd', ${cwd}
            ) WHERE id = ${threadId}`;
        }),
      ),
    interruptConversationRuns: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const runs = yield* sql<{
                id: string;
                threadId: string;
              }>`SELECT id, thread_id AS threadId FROM conversation_runs
          WHERE status IN ('preparing', 'running', 'awaiting-approval')`;

              for (const run of runs)
                yield* insertConversationEvent({
                  threadId: run.threadId,
                  runId: run.id,
                  type: "run-status",
                  status: "interrupted",
                  message:
                    "The local service stopped during this run. Send a follow-up to resume the conversation.",
                });
            }),
          );
        }),
      ),
    createTerminalSession: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const session = Schema.decodeUnknownSync(TerminalSession)(input);
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const threads = yield* sql`SELECT id FROM threads WHERE id = ${session.threadId}`;

              if (threads.length === 0)
                return yield* Effect.fail(new Error("Thread no longer exists"));

              yield* sql`INSERT INTO sessions (id, thread_id, repository_id, kind, execution_id, status, exit_code)
                VALUES (${session.id}, ${session.threadId}, ${session.repositoryId ?? null}, ${session.kind}, ${session.executionId},
                  ${session.status}, ${session.exitCode})`;
            }),
          );
        }),
      ),
    openDiffSession: (threadId, repositoryId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [workspace] = yield* sql<{ projectId: string }>`
                SELECT project_id AS projectId FROM thread_workspaces
                WHERE thread_id = ${threadId} AND repository_id = ${repositoryId}`;

              if (!workspace)
                return yield* Effect.fail(new Error("This Thread has no such workspace"));

              yield* sql`INSERT INTO diff_sessions (id, thread_id, project_id, repository_id)
                VALUES (${randomUUID()}, ${threadId}, ${workspace.projectId}, ${repositoryId})
                ON CONFLICT (thread_id, repository_id) DO NOTHING`;

              const [row] = yield* sql<{ id: string; path: string | null; staged: number }>`
                SELECT id, path, staged FROM diff_sessions
                WHERE thread_id = ${threadId} AND repository_id = ${repositoryId}`;

              return Schema.decodeUnknownSync(DiffSession)({
                id: row?.id,
                threadId,
                repositoryId,
                kind: "diff",
                file: row?.path == null ? null : { path: row.path, staged: row.staged === 1 },
              });
            }),
          );
        }),
      ),
    selectDiffFile: (sessionId, file) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const updated = yield* sql`UPDATE diff_sessions SET path = ${file?.path ?? null},
            staged = ${file?.staged ? 1 : 0} WHERE id = ${sessionId} RETURNING id`;

          if (updated.length === 0)
            return yield* Effect.fail(new Error("This diff session no longer exists"));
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
              const [row] =
                yield* sql`SELECT id, thread_id AS threadId, repository_id AS repositoryId, kind,
                execution_id AS executionId, status, exit_code AS exitCode FROM sessions WHERE id = ${sessionId}`;

              const session = Schema.decodeUnknownSync(TerminalSession)(row);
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
                Schema.decodeUnknownSync(Schema.fromJsonString(TerminalEvent))(item.event),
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

              yield* sql`UPDATE navigation SET project_id = ${projectId}, thread_id = NULL WHERE singleton = 1`;
            }),
          );
        }),
      ),
    selectThread: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const [thread] = yield* sql<{
                projectId: string;
              }>`SELECT project_id AS projectId FROM threads WHERE id = ${threadId}`;

              if (!thread) return yield* Effect.fail(new Error("Thread no longer exists"));
              yield* sql`UPDATE navigation SET project_id = ${thread.projectId}, thread_id = ${threadId} WHERE singleton = 1`;
            }),
          );
        }),
      ),
    setThreadLayout: (threadId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const layout = Schema.decodeUnknownSync(ThreadLayout)(input);
          const sql = yield* SqlClient.SqlClient;

          yield* sql.withTransaction(
            Effect.gen(function* () {
              for (const pane of layout.panes) {
                if (pane.repositoryId !== null) {
                  const workspaces = yield* sql`SELECT repository_id FROM thread_workspaces
                    WHERE thread_id = ${threadId} AND repository_id = ${pane.repositoryId}`;

                  if (workspaces.length === 0)
                    return yield* Effect.fail(new Error("This Thread has no such workspace"));
                }

                if (pane.sessionId !== null) {
                  const sessions = yield* sql`SELECT id FROM sessions WHERE id = ${pane.sessionId}
                    AND thread_id = ${threadId} AND repository_id = ${pane.repositoryId}`;

                  if (sessions.length === 0)
                    return yield* Effect.fail(
                      new Error("This terminal Session does not belong to this Thread workspace"),
                    );
                }
              }

              const updated = yield* sql`UPDATE threads SET layout_json = ${JSON.stringify(layout)}
                WHERE id = ${threadId} RETURNING id`;

              if (updated.length === 0)
                return yield* Effect.fail(new Error("Thread no longer exists"));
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
    approvalRules: (repositoryId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ rule: string }>`SELECT rule FROM approval_rules
            WHERE repository_id = ${repositoryId} ORDER BY created_at, rule`;

          // SAFETY: skip rows this build cannot read; an unknown rule must never grant anything.
          return rows.flatMap((row) =>
            Option.toArray(
              Schema.decodeUnknownOption(Schema.fromJsonString(ApprovalRule))(row.rule),
            ),
          );
        }),
      ),
    activityEvents: (projectId, since) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const starts = yield* sql<{ createdAt: string }>`SELECT
                json_extract(c.event, '$.createdAt') AS createdAt
              FROM conversation_events c JOIN threads t ON t.id = c.thread_id
              WHERE c.sequence = 1 AND (${projectId} IS NULL OR t.project_id = ${projectId})
                AND json_extract(c.event, '$.createdAt') >= ${since}`;

              const prompts = yield* sql<{ createdAt: string }>`SELECT
                json_extract(c.event, '$.createdAt') AS createdAt
              FROM conversation_events c
                JOIN threads t ON t.id = c.thread_id
                JOIN conversation_runs r ON r.id = c.run_id
              WHERE r.parent_run_id IS NULL
                AND (${projectId} IS NULL OR t.project_id = ${projectId})
                AND json_extract(c.event, '$.type') = 'message-start'
                AND json_extract(c.event, '$.role') = 'user'
                AND json_extract(c.event, '$.createdAt') >= ${since}`;

              const usage = yield* sql<{ event: string }>`SELECT c.event
              FROM conversation_events c JOIN threads t ON t.id = c.thread_id
              WHERE (${projectId} IS NULL OR t.project_id = ${projectId})
                AND json_extract(c.event, '$.type') = 'run-usage'
              ORDER BY c.thread_id, c.sequence`;

              return {
                threadStarts: starts.map((row) => row.createdAt),
                prompts: prompts.map((row) => row.createdAt),
                cumulativeUsage: usage.flatMap((row) => {
                  const event = Schema.decodeUnknownSync(Schema.fromJsonString(ConversationEvent))(
                    row.event,
                  );

                  return event.type === "run-usage" ? [event] : [];
                }),
              };
            }),
          );
        }),
      ),
    recordGenerationUsage: (kind, report) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const encoded = Schema.encodeSync(Schema.fromJsonString(RunUsage))(report);

          yield* sql`INSERT INTO generation_usage (id, kind, created_at, report)
            VALUES (${randomUUID()}, ${kind}, ${new Date().toISOString()}, ${encoded})`;
        }),
      ),
    generationUsage: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const usage = yield* sql<{ event: string }>`SELECT event FROM conversation_events
              WHERE json_extract(event, '$.type') = 'run-usage'
              ORDER BY thread_id, sequence`;

              const standalone = yield* sql<{
                kind: string;
                createdAt: string;
                report: string;
              }>`SELECT
                kind, created_at AS createdAt, report FROM generation_usage ORDER BY created_at`;

              return {
                threadUsage: usage.flatMap((row) => {
                  const event = Schema.decodeUnknownSync(Schema.fromJsonString(ConversationEvent))(
                    row.event,
                  );

                  return event.type === "run-usage" ? [event] : [];
                }),
                // SAFETY: skip rows this build cannot read; they only feed estimates.
                standalone: standalone.flatMap((row) =>
                  Option.toArray(
                    Option.all({
                      kind: Schema.decodeUnknownOption(GenerationUsageKind)(row.kind),
                      createdAt: Option.some(row.createdAt),
                      report: Schema.decodeUnknownOption(Schema.fromJsonString(RunUsage))(
                        row.report,
                      ),
                    }),
                  ),
                ),
              };
            }),
          );
        }),
      ),
    addApprovalRule: (repositoryId, rule) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const encoded = JSON.stringify(Schema.encodeSync(ApprovalRule)(rule));
          const rows = yield* sql`INSERT INTO approval_rules (repository_id, rule, created_at)
            SELECT id, ${encoded}, ${new Date().toISOString()} FROM repositories WHERE id = ${repositoryId}
            ON CONFLICT (repository_id, rule) DO UPDATE SET rule = excluded.rule
            RETURNING repository_id`;

          if (rows.length === 0)
            return yield* Effect.fail(new Error("Repository no longer exists"));
        }),
      ),
    devices: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<DeviceRow>`SELECT ${sql.unsafe(deviceColumns)} FROM devices
            WHERE revoked_at IS NULL ORDER BY created_at, id`;

          return rows.map(storedDevice);
        }),
      ),
    deviceByTokenHash: (tokenHash) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<DeviceRow>`SELECT ${sql.unsafe(deviceColumns)} FROM devices
            WHERE token_hash = ${tokenHash}`;

          return row ? storedDevice(row) : null;
        }),
      ),
    createDevice: (device, tokenHash) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT INTO devices
            (id, name, scopes, client_kind, platform, token_hash, created_at, last_seen_at, last_seen_ip)
            VALUES (${device.id}, ${device.name.trim()}, ${JSON.stringify(device.scopes)},
              ${device.clientKind}, ${device.platform}, ${tokenHash}, ${device.createdAt},
              ${device.lastSeenAt}, ${device.lastSeenIp})`;
        }),
      ),
    renameDevice: (deviceId, name) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE devices SET name = ${name.trim()}
            WHERE id = ${deviceId} AND revoked_at IS NULL RETURNING id`;

          return rows.length > 0;
        }),
      ),
    revokeDevice: (deviceId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE devices SET revoked_at = ${new Date().toISOString()}
            WHERE id = ${deviceId} AND revoked_at IS NULL RETURNING id`;

          return rows.length > 0;
        }),
      ),
    markDeviceSeen: (deviceId, seen) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`UPDATE devices SET last_seen_at = ${seen.at}, last_seen_ip = ${seen.ip}
            WHERE id = ${deviceId} AND revoked_at IS NULL
              AND (last_seen_at IS NULL OR last_seen_at < ${seen.unseenSince}
                OR last_seen_ip IS NOT ${seen.ip})
            RETURNING id`;

          return rows.length > 0;
        }),
      ),
    remoteListener: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            enabled: number;
            host: string;
            port: number;
            publicUrl: string | null;
          }>`SELECT enabled, host, port, public_url AS publicUrl FROM remote_listener WHERE singleton = 1`;

          return row ? { ...row, enabled: row.enabled === 1 } : null;
        }),
      ),
    setRemoteListener: (listener) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT INTO remote_listener (singleton, enabled, host, port, public_url)
            VALUES (1, ${listener.enabled ? 1 : 0}, ${listener.host}, ${listener.port}, ${listener.publicUrl})
            ON CONFLICT(singleton) DO UPDATE SET enabled = excluded.enabled, host = excluded.host,
              port = excluded.port, public_url = excluded.public_url`;
        }),
      ),
    bots: () => runtime.runPromise(readBots),
    bot: (botId) => runtime.runPromise(readBot(botId)),
    createBot: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const bot = Schema.decodeUnknownSync(Bot)({
            ...input,
            name: input.name.trim(),
            title: input.title.trim(),
            position: 0,
          });

          // SAFETY: the position read and the insert share one transaction so concurrent creates can't both take MAX(position) + 1. No UNIQUE(position): archived bots keep theirs and may share it with active ones.
          return yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`INSERT INTO bots (id, name, title, description,
                  instructions, image, harness_id, agent_account_id, model, effort, approval_mode,
                  skills_json, mcp_servers_json, availability_json, position, created_at, archived_at)
                SELECT ${bot.id}, ${bot.name}, ${bot.title}, ${bot.description}, ${bot.instructions},
                  ${bot.image}, ${bot.harnessId}, ${bot.agentAccountId}, ${bot.model}, ${bot.effort},
                  ${bot.approvalMode}, ${JSON.stringify(bot.skills)}, ${JSON.stringify(bot.mcpServers)},
                  ${JSON.stringify(bot.availability)}, COALESCE(MAX(position) + 1, 0), ${bot.createdAt},
                  ${bot.archivedAt}
                FROM bots`;

                return (yield* readBot(bot.id))!;
              }),
            )
            .pipe(claimingBotName);
        }),
      ),
    updateBot: (botId, patch) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql
            .withTransaction(
              Effect.gen(function* () {
                const current = yield* readBot(botId);

                if (!current) return null;
                const bot = Schema.decodeUnknownSync(Bot)({
                  ...current,
                  ...patch,
                  name: (patch.name ?? current.name).trim(),
                  title: (patch.title ?? current.title).trim(),
                });

                yield* sql`UPDATE bots SET name = ${bot.name}, title = ${bot.title},
                  description = ${bot.description}, instructions = ${bot.instructions},
                  image = ${bot.image}, harness_id = ${bot.harnessId},
                  agent_account_id = ${bot.agentAccountId}, model = ${bot.model},
                  effort = ${bot.effort}, approval_mode = ${bot.approvalMode},
                  skills_json = ${JSON.stringify(bot.skills)},
                  mcp_servers_json = ${JSON.stringify(bot.mcpServers)},
                  availability_json = ${JSON.stringify(bot.availability)}
                WHERE id = ${botId}`;

                return bot;
              }),
            )
            .pipe(claimingBotName);
        }),
      ),
    setBotArchived: (botId, archived) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if (!archived) {
            const rows =
              yield* sql`UPDATE bots SET archived_at = NULL WHERE id = ${botId} RETURNING id`.pipe(
                claimingBotName,
              );

            return rows.length !== 0;
          }

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const rows =
                yield* sql`UPDATE bots SET archived_at = COALESCE(archived_at, ${new Date().toISOString()})
                  WHERE id = ${botId} RETURNING id`;

              yield* sql`UPDATE brigade_settings SET default_bot_id = NULL WHERE default_bot_id = ${botId}`;

              return rows.length !== 0;
            }),
          );
        }),
      ),
    reorderBots: (botIds) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const active = yield* sql<{
                id: string;
              }>`SELECT id FROM bots WHERE archived_at IS NULL`;

              const ids = new Set(botIds);

              if (
                ids.size !== botIds.length ||
                ids.size !== active.length ||
                active.some((bot) => !ids.has(bot.id))
              )
                return false;

              for (const [position, botId] of botIds.entries())
                yield* sql`UPDATE bots SET position = ${position} WHERE id = ${botId}`;

              return true;
            }),
          );
        }),
      ),
    setDefaultBotId: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if (botId !== null) {
            const rows =
              yield* sql`SELECT id FROM bots WHERE id = ${botId} AND archived_at IS NULL`;

            if (rows.length === 0) return false;
          }

          yield* sql`INSERT INTO brigade_settings (singleton, default_bot_id) VALUES (1, ${botId})
            ON CONFLICT(singleton) DO UPDATE SET default_bot_id = excluded.default_bot_id`;

          return true;
        }),
      ),
    close: () => runtime.dispose(),
  };
}
