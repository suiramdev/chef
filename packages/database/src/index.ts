import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

import {
  AgentAccount,
  AgentAccountSettings,
  ApprovalRule,
  Bot,
  ThreadEvent,
  withoutRewoundRuns,
  defaultMissionName,
  DiffSession,
  Draft,
  type EffortLevel,
  ForgeHost,
  Machine,
  MessageAttachment,
  AgentAvatarId,
  type Author,
  type MessageContext,
  messageContext,
  Project,
  ProjectId,
  RephraseSettings,
  ThreadSettings,
  RunUsage,
  defaultRephraseSettings,
  defaultThreadSettings,
  Repository,
  RepositoryLocation,
  Session,
  TerminalEvent,
  TerminalSession,
  McpServerSettings,
  Mission,
  Thread,
  ThreadName,
  MissionId,
  AgentConversation,
  AgentConversationSummary,
  MissionWorkspace,
  User,
  UserInvite,
  type UserRole,
} from "@chef/domain";
import { Cause, Effect, Exit, ManagedRuntime, Match, Option, Schema, Struct } from "effect";
import { SqlClient, SqlError, type Statement } from "effect/sql";

import * as SqliteClient from "./sqlite-client";

type RunUsageEvent = Extract<ThreadEvent, { type: "run-usage" }>;

export type ActivityEvents = {
  missionStarts: ReadonlyArray<string>;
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
  missionUsage: ReadonlyArray<RunUsageEvent>;
  standalone: ReadonlyArray<{ kind: GenerationUsageKind; createdAt: string; report: RunUsage }>;
};

type WithoutSequence<T> = T extends unknown ? Omit<T, "sequence" | "createdAt"> : never;

// SAFETY: frozen shapes of the layouts stored before Missions and Threads; only the legacy migration chain reads them.
const LegacyPane = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["chat", "terminal", "changes", "pull-request"]),
  repositoryId: Schema.NullOr(Schema.String),
  sessionId: Schema.NullOr(Schema.String),
});

const LegacySplit = Schema.Struct({
  id: Schema.String,
  orientation: Schema.Literals(["horizontal", "vertical"]),
  first: Schema.String,
  second: Schema.String,
  ratio: Schema.Number,
});

const LegacyLayout = Schema.Struct({
  rootId: Schema.NullOr(Schema.String),
  panes: Schema.Array(LegacyPane),
  groups: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      tabIds: Schema.Array(Schema.String),
      activeTabId: Schema.NullOr(Schema.String),
    }),
  ),
  splits: Schema.Array(LegacySplit),
});

type LegacyLayout = typeof LegacyLayout.Type;

// SAFETY: missions.layout_json held the pane layout Missions no longer have. Nothing reads it, but older databases declare it NOT NULL without a default, so new rows still write this frozen value.
const legacyDefaultLayout = {
  rootId: "thread",
  panes: [{ id: "thread", kind: "thread", repositoryId: null, sessionId: null }],
  groups: [{ id: "thread", tabIds: ["thread"], activeTabId: "thread" }],
  splits: [],
};

const legacyLayoutJson = JSON.stringify(legacyDefaultLayout);

// SAFETY: renames happen in two passes, "thread" to "mission" first, so the old conversations table can take the name threads.
const renameToMissionsAndThreads = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tables = () =>
    sql<{ name: string }>`SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`.pipe(
      Effect.map((rows) => rows.map((row) => row.name)),
    );

  for (const [from, to] of [
    ["thread", "mission"],
    ["conversation", "thread"],
  ] as const) {
    for (const table of yield* tables())
      if (table.includes(from))
        yield* sql.unsafe(`ALTER TABLE "${table}" RENAME TO "${table.replaceAll(from, to)}"`);

    for (const table of yield* tables())
      for (const column of yield* sql<{
        name: string;
      }>`SELECT name FROM pragma_table_info(${table})`)
        if (column.name.includes(from))
          yield* sql.unsafe(
            `ALTER TABLE "${table}" RENAME COLUMN "${column.name}" TO "${column.name.replaceAll(from, to)}"`,
          );
  }

  const indexes = yield* sql<{ name: string; sql: string }>`SELECT name, sql FROM sqlite_master
    WHERE type = 'index' AND sql IS NOT NULL
      AND (name LIKE '%thread%' OR name LIKE '%conversation%')`;

  for (const index of indexes) {
    const name = index.name.replaceAll("thread", "mission").replaceAll("conversation", "thread");

    yield* sql.unsafe(`DROP INDEX "${index.name}"`);
    yield* sql.unsafe(index.sql.replace(index.name, name));
  }

  yield* sql`UPDATE thread_events SET event = json_remove(
      json_set(event, '$.missionId', json_extract(event, '$.threadId')), '$.threadId')
    WHERE json_extract(event, '$.threadId') IS NOT NULL`;

  yield* sql`UPDATE thread_events SET event = json_set(event, '$.type', 'thread-rewound')
    WHERE json_extract(event, '$.type') = 'conversation-rewound'`;

  yield* sql`UPDATE thread_events SET event = json_set(event, '$.context.mentions', (
      SELECT json_group_array(CASE WHEN json_extract(mention.value, '$.target.type') = 'thread'
        THEN json_set(json_remove(mention.value, '$.target.threadId'),
          '$.target.type', 'mission', '$.target.missionId', json_extract(mention.value, '$.target.threadId'))
        ELSE json(mention.value) END)
      FROM json_each(event, '$.context.mentions') AS mention))
    WHERE json_extract(event, '$.type') = 'message-start'
      AND json_type(event, '$.context.mentions') = 'array'`;

  yield* sql`UPDATE missions SET layout_json = json_set(layout_json, '$.panes', (
      SELECT json_group_array(CASE
        WHEN json_extract(pane.value, '$.kind') <> 'chat' THEN json(pane.value)
        WHEN json_type(pane.value, '$.conversationId') IS NULL
          THEN json_set(pane.value, '$.kind', 'thread')
        ELSE json_set(json_remove(pane.value, '$.conversationId'),
          '$.kind', 'thread', '$.threadId', json_extract(pane.value, '$.conversationId')) END)
      FROM json_each(layout_json, '$.panes') AS pane))
    WHERE json_type(layout_json, '$.panes') = 'array'`;

  yield* sql`ALTER TABLE threads ADD COLUMN last_activity_at TEXT NOT NULL DEFAULT ''`;
  yield* sql`ALTER TABLE threads ADD COLUMN last_read_at TEXT`;
  yield* sql`UPDATE threads SET
      last_activity_at = (SELECT last_activity_at FROM missions WHERE missions.id = threads.mission_id),
      last_read_at = (SELECT last_read_at FROM missions WHERE missions.id = threads.mission_id)`;

  yield* sql`UPDATE missions SET name = ${defaultMissionName} WHERE name = 'New thread'`;
});

export type ThreadEventInput = WithoutSequence<ThreadEvent>;

export type ThreadRewound = Extract<ThreadEvent, { type: "thread-rewound" }>;

export type ThreadRunContext = Omit<MessageContext, "attachments"> & {
  attachmentIds: ReadonlyArray<string>;
};

export type DraftContent = Pick<Draft, "title" | "body">;

export type ReadMark = "missing" | "unchanged" | "changed";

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
  readonly userId: string | null;
};

export type UserAdmission =
  | { readonly kind: "setup" }
  | { readonly kind: "invite"; readonly secretHash: string }
  | { readonly kind: "open" };

export type UserCreation =
  | { readonly kind: "created"; readonly user: User }
  | {
      readonly kind: "refused";
      readonly reason: "setup-done" | "invite-unknown" | "invite-required" | "email-taken";
    };

export type UserChange = "changed" | "unknown" | "last-admin";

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

export class BotNameTakenError extends Error {
  readonly field = "name";

  constructor() {
    super("Another agent already uses this name. Pick a different name.");
  }
}

export class ThreadRewindError extends Error {}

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
    missions: ReadonlyArray<Mission>;
    threads: ReadonlyArray<Thread>;
    sessions: ReadonlyArray<Session>;
    drafts: ReadonlyArray<Draft>;
    lastProjectId: string | null;
    lastMissionId: string | null;
    disabledForgeHosts: ReadonlyArray<ForgeHost>;
    agentAccountSettings: ReadonlyArray<AgentAccountSettings>;
    rephraseSettings: RephraseSettings;
    threadSettings: ThreadSettings;
    bots: ReadonlyArray<Bot>;
    defaultBotId: string | null;
    agentConversations: ReadonlyArray<AgentConversationSummary>;
  }>;
  setRephraseSettings(settings: RephraseSettings): Promise<void>;
  setThreadSettings(settings: ThreadSettings): Promise<void>;
  threadSettings(): Promise<ThreadSettings>;
  agentAccountSettings(agentAccountId: string): Promise<AgentAccountSettings>;
  setAgentAccountModels(
    agentAccountId: string,
    models: AgentAccountSettings["models"],
  ): Promise<boolean>;
  setAgentAccountDefault(
    agentAccountId: string,
    model: AgentAccountSettings["defaultModel"],
    effort: AgentAccountSettings["defaultEffort"],
    effortAuto: boolean,
  ): Promise<boolean>;
  setAgentAccountTitleModel(
    agentAccountId: string,
    model: AgentAccountSettings["titleModel"],
  ): Promise<boolean>;
  setAgentAccountAutoEffortCeiling(
    agentAccountId: string,
    ceiling: EffortLevel | null,
  ): Promise<boolean>;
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
  piPackages(): Promise<ReadonlyArray<string>>;
  addPiPackage(source: string, replacing: ReadonlyArray<string>): Promise<void>;
  removePiPackage(source: string): Promise<void>;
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
    | { status: "deleted"; missionIds: ReadonlyArray<string>; attachmentIds: ReadonlyArray<string> }
    | { status: "missing" | "busy" }
  >;
  selectProject(projectId: string | null): Promise<void>;
  selectMission(missionId: string): Promise<void>;
  updateMission(mission: Mission): Promise<void>;
  renameMission(missionId: string, name: string): Promise<boolean>;
  nameMission(missionId: string, name: string): Promise<boolean>;
  setMissionArchived(missionId: string, archived: boolean): Promise<boolean>;
  restoreArchivedMissions(missionIds: ReadonlyArray<string>): Promise<ReadonlyArray<string>>;
  deleteMissions(
    missionIds: ReadonlyArray<string>,
    scope: "archived" | "any",
  ): Promise<{ missionIds: ReadonlyArray<string>; attachmentIds: ReadonlyArray<string> }>;
  // SAFETY: "unchanged" means the row exists and already had that read state, so callers publish nothing.
  setMissionRead(missionId: string, read: boolean): Promise<ReadMark>;
  setThreadRead(threadId: string, read: boolean): Promise<ReadMark>;
  renameThread(threadId: string, name: string): Promise<boolean>;
  nameThread(threadId: string, name: string): Promise<boolean>;
  createDraft(
    draft: DraftContent & { projectId: string; createdBy: string | null },
  ): Promise<string | null>;
  draftCreator(draftId: string): Promise<{ readonly createdBy: string | null } | null>;
  updateDraft(draftId: string, draft: DraftContent): Promise<boolean>;
  deleteDraft(draftId: string): Promise<boolean>;
  markDraftLaunched(draftId: string, missionId: string): Promise<boolean>;
  // SAFETY: omitting threadId runs in the Mission's primary thread, whose id is the Mission id. The run's first message delivers the results of `delivers`, the conversations marked delivered with it.
  beginThreadRun(
    mission: Mission,
    runId: string,
    prompt: string,
    create: boolean,
    context: ThreadRunContext,
    threadId?: string,
    delivers?: ReadonlyArray<string>,
    // SAFETY: who wrote the prompt when it isn't the user: an agent's conversation brief or conversation result.
    author?: Author,
  ): Promise<ReadonlyArray<ThreadEvent>>;
  appendUserMessage(
    missionId: string,
    runId: string,
    prompt: string,
    context: ThreadRunContext,
    author?: Author,
  ): Promise<ReadonlyArray<ThreadEvent>>;
  createThread(missionId: string): Promise<string>;
  threadMission(threadId: string): Promise<string | null>;
  missionThreads(missionId: string): Promise<ReadonlyArray<string>>;
  stageAttachment(attachment: MessageAttachment, missionId?: string): Promise<void>;
  missionAttachment(missionId: string, attachmentId: string): Promise<MessageAttachment | null>;
  stagedAttachment(attachmentId: string): Promise<MessageAttachment | null>;
  discardUnsentAttachments(
    stagedBefore: Date,
    storedIds: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<string>>;
  appendThreadEvent(event: ThreadEventInput): Promise<ThreadEvent>;
  beginChildRun(
    missionId: string,
    parentRunId: string,
    runId: string,
    mission: string,
    tools: ReadonlyArray<string>,
    participation?: ChildRunParticipation,
  ): Promise<ReadonlyArray<ThreadEvent>>;
  agentSession(threadId: string, botId: string): Promise<{ sessionId: string; cwd: string } | null>;
  setAgentSession(threadId: string, botId: string, sessionId: string, cwd: string): Promise<void>;
  threadReplay(
    threadId: string,
    after: number,
  ): Promise<{ events: ReadonlyArray<ThreadEvent>; cursor: number; watermark: number }>;
  threadSession(
    threadId: string,
  ): Promise<{ sessionId: string; cwd: string | null; resumeAt: string | null } | null>;
  setThreadSession(threadId: string, sessionId: string, cwd: string): Promise<void>;
  setRunCheckpoint(runId: string, sessionId: string, checkpoint: string): Promise<void>;
  rewindThread(threadId: string, messageId: string): Promise<ThreadRewound>;
  interruptThreadRuns(): Promise<void>;
  // SAFETY: saves the conversation with a thread of its own and records it in the creator's run, all at once.
  createConversation(
    conversation: Omit<
      AgentConversation,
      "threadId" | "status" | "result" | "createdAt" | "startedAt"
    >,
    creatorRunId: string,
  ): Promise<{ conversation: AgentConversation; event: ThreadEvent }>;
  conversation(conversationId: string): Promise<AgentConversation | null>;
  threadConversation(threadId: string): Promise<AgentConversation | null>;
  // SAFETY: the conversations handed off from this thread, in the order they were created.
  conversationsStartedIn(threadId: string): Promise<ReadonlyArray<AgentConversation>>;
  // SAFETY: atomically starts the Mission's next ready conversation, if fewer than the limit run; an edit conversation only when `edit` allows one and none runs.
  claimConversation(
    missionId: string,
    edit: boolean,
    limit: number,
  ): Promise<AgentConversation | null>;
  setConversationStatus(
    conversationId: string,
    status: "ready" | "running" | "awaiting-approval",
  ): Promise<void>;
  finishConversation(
    conversationId: string,
    status: "done" | "failed" | "stopped",
    result: string | null,
  ): Promise<boolean>;
  // SAFETY: a finished conversation's thread took another turn (its own conversations reported back); that turn's answer becomes the conversation's result, to deliver again.
  refreshConversationResult(conversationId: string, result: string | null): Promise<boolean>;
  // SAFETY: stops a conversation still waiting its turn; a running conversation stops through its run.
  stopConversation(missionId: string, conversationId: string): Promise<boolean>;
  restartConversation(missionId: string, conversationId: string): Promise<boolean>;
  // SAFETY: the daemon stopped while these conversations ran; they go back to ready and resume in their saved engine session.
  recoverConversations(): Promise<void>;
  // SAFETY: finished conversations whose result hasn't reached their creator's thread yet.
  undeliveredConversations(scope?: {
    readonly missionId?: string;
    readonly creatorThreadId?: string;
  }): Promise<ReadonlyArray<AgentConversation>>;
  readyMissions(): Promise<ReadonlyArray<string>>;
  createTerminalSession(session: TerminalSession): Promise<void>;
  openDiffSession(missionId: string, repositoryId: string): Promise<DiffSession>;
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
  activityEvents(
    projectId: string | null,
    since: string,
    botId?: string | null,
  ): Promise<ActivityEvents>;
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
  users(): Promise<ReadonlyArray<User>>;
  hasUsers(): Promise<boolean>;
  userById(userId: string): Promise<User | null>;
  userCredentials(email: string): Promise<{ user: User; passwordHash: string } | null>;
  createUser(
    user: Omit<User, "role">,
    passwordHash: string,
    admission: UserAdmission,
  ): Promise<UserCreation>;
  setUserRole(
    userId: string,
    role: UserRole,
    roleScopes: ReadonlyArray<string>,
  ): Promise<UserChange>;
  removeUser(userId: string): Promise<UserChange>;
  userInvites(): Promise<ReadonlyArray<UserInvite>>;
  createUserInvite(invite: UserInvite, secretHash: string): Promise<"created" | "email-taken">;
  revokeUserInvite(inviteId: string): Promise<boolean>;
  missionCreators(
    missionIds?: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<{ readonly id: string; readonly createdBy: string | null }>>;
  sessionMission(sessionId: string): Promise<string | null>;
  remoteListener(): Promise<StoredRemoteListener | null>;
  setRemoteListener(listener: StoredRemoteListener): Promise<void>;
  bots(): Promise<ReadonlyArray<Bot>>;
  bot(botId: string): Promise<Bot | null>;
  createBot(bot: Omit<Bot, "position">): Promise<Bot>;
  updateBot(botId: string, patch: BotPatch): Promise<Bot | null>;
  setBotArchived(botId: string, archived: boolean): Promise<boolean>;
  reorderBots(botIds: ReadonlyArray<string>): Promise<boolean>;
  setDefaultBotId(botId: string | null): Promise<boolean>;
  seedBots(bots: ReadonlyArray<Omit<Bot, "position">>): Promise<boolean>;
  close(): Promise<void>;
}

export type ChildRunParticipation = Pick<
  Extract<ThreadEvent, { type: "run-started" }>,
  "kind" | "agent" | "requestedBy" | "requesterRunId" | "requesterCallId"
>;

export type BotPatch = Partial<Omit<Bot, "id" | "position" | "createdAt" | "archivedAt">>;

type BotRow = {
  id: string;
  name: string;
  title: string;
  description: string;
  instructions: string;
  image: string | null;
  avatar: string | null;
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

const botColumns = `id, name, title, description, instructions, image, avatar, harness_id AS harnessId,
  agent_account_id AS agentAccountId, model, effort, approval_mode AS approvalMode,
  skills_json AS skills, mcp_servers_json AS mcpServers, availability_json AS availability,
  position, created_at AS createdAt, archived_at AS archivedAt`;

const StoredBot = Schema.Struct({
  ...Bot.fields,
  skills: Schema.fromJsonString(Bot.fields.skills),
  mcpServers: Schema.fromJsonString(Bot.fields.mcpServers),
  availability: Schema.fromJsonString(Bot.fields.availability),
});

const decodeStoredBot = Schema.decodeUnknownSync(StoredBot);
const isAgentAvatarId = Schema.is(AgentAvatarId);

const decodeLegacySkills = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

const upgradeLegacySkills = (json: string) =>
  Option.match(decodeLegacySkills(json), {
    onNone: () => json,
    onSome: (names) =>
      JSON.stringify(names.length === 0 ? { type: "all" } : { type: "selected", names }),
  });

const decodeBot = (row: BotRow) =>
  decodeStoredBot({
    ...row,
    avatar: isAgentAvatarId(row.avatar) ? row.avatar : null,
    skills: upgradeLegacySkills(row.skills),
  });

const insertedBotColumns = `id, name, title, description, instructions, image, avatar, harness_id,
  agent_account_id, model, effort, approval_mode, skills_json, mcp_servers_json, availability_json,
  position, created_at, archived_at`;

const botValues = (
  sql: SqlClient.SqlClient,
  bot: Omit<Bot, "position">,
  position: Statement.Fragment,
) => sql`${bot.id}, ${bot.name}, ${bot.title}, ${bot.description}, ${bot.instructions},
  ${bot.image}, ${bot.avatar}, ${bot.harnessId}, ${bot.agentAccountId}, ${bot.model}, ${bot.effort},
  ${bot.approvalMode}, ${JSON.stringify(bot.skills)}, ${JSON.stringify(bot.mcpServers)},
  ${JSON.stringify(bot.availability)}, ${position}, ${bot.createdAt}, ${bot.archivedAt}`;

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
  userId: string | null;
};

const deviceColumns = `id, name, scopes, client_kind AS clientKind, platform, created_at AS createdAt,
  last_seen_at AS lastSeenAt, last_seen_ip AS lastSeenIp, revoked_at AS revokedAt, user_id AS userId`;

const StoredDeviceScopes = Schema.fromJsonString(Schema.Array(Schema.String));

function storedDevice(row: DeviceRow): StoredDevice {
  return { ...row, scopes: Schema.decodeUnknownSync(StoredDeviceScopes)(row.scopes) };
}

const userColumns = "id, email, name, role, created_at AS createdAt";

const decodeUsers = Schema.decodeUnknownSync(Schema.Array(User));

// SAFETY: the highest user_version this build's migrations write; bump it with every new versioned step.
export const schemaVersion = 21;

export class NewerDatabaseError extends Error {
  override readonly name = "NewerDatabaseError";

  constructor(readonly version: number) {
    super(
      `Chef's data was saved by a newer version of Chef (database version ${version}, this one supports up to ${schemaVersion}). Update Chef to open it.`,
    );
  }
}

const readThreadSettings = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [thread] = yield* sql<{
    settings: string;
  }>`SELECT settings FROM thread_settings WHERE singleton = 1`;

  return thread
    ? Schema.decodeUnknownOption(Schema.fromJsonString(ThreadSettings))(thread.settings).pipe(
        Option.getOrElse(() => defaultThreadSettings),
      )
    : defaultThreadSettings;
});

export async function openDatabase(filename: string): Promise<Database> {
  const runtime = ManagedRuntime.make(SqliteClient.layer(filename));

  const migration = await runtime.runPromiseExit(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`PRAGMA foreign_keys = OFF`;
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            // SAFETY: an older Chef must not migrate or read a database a newer Chef already reshaped; its queries would fail with unrelated errors.
            const [stored] = yield* sql<{ user_version: number }>`PRAGMA user_version`;

            if ((stored?.user_version ?? 0) > schemaVersion)
              return yield* Effect.fail(new NewerDatabaseError(stored!.user_version));

            // SAFETY: legacy statements on the old thread and conversation tables run only before the rename to Missions and Threads.
            const [renamed] =
              yield* sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'missions'`;

            yield* Effect.gen(function* () {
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

              const repositoryColumns = yield* sql<{
                name: string;
              }>`PRAGMA table_info(repositories)`;

              if (!repositoryColumns.some((column) => column.name === "base_branch"))
                yield* sql`ALTER TABLE repositories ADD COLUMN base_branch TEXT`;

              yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS repositories_project_identity ON repositories(project_id, id)`;

              if (!renamed) {
                const threadColumns = yield* sql<{ name: string }>`PRAGMA table_info(threads)`;
                const legacyThreads = threadColumns.some(
                  (column) => column.name === "repository_id",
                )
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

                const runColumns = yield* sql<{
                  name: string;
                }>`PRAGMA table_info(conversation_runs)`;

                if (!runColumns.some((column) => column.name === "parent_run_id")) {
                  yield* sql`ALTER TABLE conversation_runs ADD COLUMN parent_run_id TEXT REFERENCES conversation_runs(id)`;
                  yield* sql`DROP INDEX IF EXISTS conversation_active_run`;
                }

                yield* sql`CREATE TABLE IF NOT EXISTS conversation_events (
            thread_id TEXT NOT NULL REFERENCES threads(id), run_id TEXT NOT NULL REFERENCES conversation_runs(id),
            sequence INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (thread_id, sequence)
          )`;

                // SAFETY: idempotent and outside user_version, like devices; each Thread keeps its history as its primary conversation, whose id is the Thread id.
                yield* sql`CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id), created_at TEXT NOT NULL,
            resume_token TEXT, harness_session_cwd TEXT
          )`;

                yield* sql`CREATE INDEX IF NOT EXISTS conversations_thread ON conversations(thread_id)`;

                if (!runColumns.some((column) => column.name === "conversation_id")) {
                  yield* sql`ALTER TABLE conversation_runs ADD COLUMN conversation_id TEXT REFERENCES conversations(id)`;
                  yield* sql`UPDATE conversation_runs SET conversation_id = thread_id`;
                  yield* sql`DROP INDEX IF EXISTS conversation_active_run`;
                }

                yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS conversation_active_run ON conversation_runs(conversation_id)
            WHERE parent_run_id IS NULL AND status IN ('preparing', 'running', 'awaiting-approval')`;

                const eventColumns = yield* sql<{
                  name: string;
                }>`PRAGMA table_info(conversation_events)`;

                if (!eventColumns.some((column) => column.name === "conversation_id")) {
                  yield* sql`CREATE TABLE conversation_events_next (
              thread_id TEXT NOT NULL REFERENCES threads(id),
              conversation_id TEXT NOT NULL REFERENCES conversations(id),
              run_id TEXT NOT NULL REFERENCES conversation_runs(id),
              sequence INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (conversation_id, sequence)
            )`;

                  yield* sql`INSERT INTO conversation_events_next (thread_id, conversation_id, run_id, sequence, event)
              SELECT thread_id, thread_id, run_id, sequence, event FROM conversation_events`;

                  const typed = yield* sql`SELECT 1 FROM sqlite_master
              WHERE type = 'index' AND name = 'conversation_events_type'`;

                  yield* sql`DROP TABLE conversation_events`;
                  yield* sql`ALTER TABLE conversation_events_next RENAME TO conversation_events`;
                  yield* sql`CREATE INDEX IF NOT EXISTS conversation_events_thread ON conversation_events(thread_id)`;

                  if (typed.length)
                    yield* sql`CREATE INDEX conversation_events_type
                  ON conversation_events(json_extract(event, '$.type'))`;
                }
              }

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

              const threadColumnsNow = renamed
                ? []
                : yield* sql<{ name: string }>`PRAGMA table_info(threads)`;

              if (
                !renamed &&
                !threadColumnsNow.some((column) => column.name === "harness_session_cwd")
              )
                yield* sql`ALTER TABLE threads ADD COLUMN harness_session_cwd TEXT`;

              if (!renamed && !threadColumnsNow.some((column) => column.name === "resume_token"))
                yield* sql`ALTER TABLE threads ADD COLUMN resume_token TEXT`;

              yield* sql`CREATE TABLE IF NOT EXISTS agent_accounts (
            id TEXT PRIMARY KEY,
            harness_id TEXT NOT NULL,
            name TEXT NOT NULL,
            config_directory TEXT,
            enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
            UNIQUE (harness_id, name)
          )`;

              const accountColumns = yield* sql<{
                name: string;
              }>`PRAGMA table_info(agent_accounts)`;

              const [accountsVersion] = yield* sql<{
                user_version: number;
              }>`PRAGMA user_version`;

              // SAFETY: version 14 drops `enabled`; only databases that haven't reached it still need the column for the earlier steps.
              if (
                (accountsVersion?.user_version ?? 0) < 14 &&
                !accountColumns.some((column) => column.name === "enabled")
              )
                yield* sql`ALTER TABLE agent_accounts ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1
                CHECK (enabled IN (0, 1))`;

              yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS agent_accounts_default ON agent_accounts(harness_id)
            WHERE config_directory IS NULL`;

              if (
                !renamed &&
                !threadColumnsNow.some((column) => column.name === "agent_account_id")
              )
                yield* sql`ALTER TABLE threads ADD COLUMN agent_account_id TEXT REFERENCES agent_accounts(id)`;

              if (!renamed && !threadColumnsNow.some((column) => column.name === "model"))
                yield* sql`ALTER TABLE threads ADD COLUMN model TEXT`;

              if (!renamed && !threadColumnsNow.some((column) => column.name === "effort"))
                yield* sql`ALTER TABLE threads ADD COLUMN effort TEXT
                CHECK (effort IN ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'))`;

              if (!renamed && !threadColumnsNow.some((column) => column.name === "approval_mode"))
                yield* sql`ALTER TABLE threads ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'ask'
                CHECK (approval_mode IN ('ask', 'auto'))`;

              if (
                !renamed &&
                !threadColumnsNow.some((column) => column.name === "last_activity_at")
              ) {
                yield* sql`ALTER TABLE threads ADD COLUMN last_activity_at TEXT NOT NULL DEFAULT ''`;
                yield* sql`UPDATE threads SET last_activity_at = COALESCE(
                (SELECT MAX(json_extract(event, '$.createdAt')) FROM conversation_events
                  WHERE thread_id = threads.id),
                ${new Date().toISOString()}
              )`;
              }

              if (!renamed && !threadColumnsNow.some((column) => column.name === "last_read_at")) {
                yield* sql`ALTER TABLE threads ADD COLUMN last_read_at TEXT`;
                yield* sql`UPDATE threads SET last_read_at = last_activity_at`;
              }

              if (!renamed && !threadColumnsNow.some((column) => column.name === "archived_at"))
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
                CHECK (default_effort IN ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'))`;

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

              if (!renamed) {
                const sessionColumns = yield* sql<{ name: string }>`PRAGMA table_info(sessions)`;

                if (!sessionColumns.some((column) => column.name === "repository_id")) {
                  yield* sql`ALTER TABLE sessions ADD COLUMN repository_id TEXT REFERENCES repositories(id)`;
                  yield* sql`UPDATE sessions SET repository_id = (
              SELECT repository_id FROM thread_workspaces WHERE thread_id = sessions.thread_id
            ) WHERE (SELECT COUNT(*) FROM thread_workspaces WHERE thread_id = sessions.thread_id) = 1`;
                }

                if (!renamed && !threadColumnsNow.some((column) => column.name === "layout_json")) {
                  yield* sql.unsafe(
                    `ALTER TABLE threads ADD COLUMN layout_json TEXT NOT NULL DEFAULT '${legacyLayoutJson}'`,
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

                    const panes: LegacyLayout["panes"][number][] = [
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

                    const layout: LegacyLayout = {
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
                        panes: Schema.Array(LegacyPane),
                        splits: Schema.Array(LegacySplit),
                      }),
                    ),
                  )(row.layout);

                  const layout = Schema.decodeUnknownSync(LegacyLayout)({
                    ...previous,
                    groups: previous.panes.map((pane) => ({
                      id: pane.id,
                      tabIds: [pane.id],
                      activeTabId: pane.id,
                    })),
                  });

                  yield* sql`UPDATE threads SET layout_json = ${JSON.stringify(layout)} WHERE id = ${row.id}`;
                }
              }

              yield* sql`CREATE TABLE IF NOT EXISTS terminal_events (
            session_id TEXT NOT NULL REFERENCES sessions(id),
            sequence INTEGER NOT NULL,
            event TEXT NOT NULL,
            PRIMARY KEY (session_id, sequence)
          )`;

              yield* sql`CREATE TABLE IF NOT EXISTS navigation (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), project_id TEXT REFERENCES projects(id))`;
              yield* sql`INSERT OR IGNORE INTO navigation (singleton, project_id) VALUES (1, NULL)`;

              if (!renamed) {
                const navigationColumns = yield* sql<{
                  name: string;
                }>`PRAGMA table_info(navigation)`;

                if (!navigationColumns.some((column) => column.name === "thread_id"))
                  yield* sql`ALTER TABLE navigation ADD COLUMN thread_id TEXT REFERENCES threads(id)`;
              }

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

              if (!renamed) {
                yield* sql`CREATE TABLE IF NOT EXISTS conversation_settings (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          settings TEXT NOT NULL
        )`;
              }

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

              const brigadeColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(brigade_settings)`).map((column) => column.name);

              const botColumnNames = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(bots)`).map((column) => column.name);

              if (!botColumnNames.includes("avatar"))
                yield* sql`ALTER TABLE bots ADD COLUMN avatar TEXT`;

              if (!brigadeColumns.includes("seeded"))
                yield* sql`ALTER TABLE brigade_settings ADD COLUMN seeded INTEGER NOT NULL DEFAULT 0
                  CHECK (seeded IN (0, 1))`;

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

              yield* sql`CREATE TABLE IF NOT EXISTS pi_packages (
          source TEXT PRIMARY KEY,
          installed_at TEXT NOT NULL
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

              // SAFETY: version 2 seeded the Claude Code default account; version 13 seeds the default Pi account instead and moves every Claude Mission to it.
              if ((version?.user_version ?? 0) < 2) yield* sql`PRAGMA user_version = 2`;

              if ((version?.user_version ?? 0) < 3) yield* sql`PRAGMA user_version = 3`;

              if ((version?.user_version ?? 0) < 4) {
                if (!renamed)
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

                if (!renamed)
                  yield* sql`UPDATE threads SET resume_token = json_object(
                  'engine', COALESCE(harness_id, 'claude'),
                  'value', harness_session_id,
                  'cwd', harness_session_cwd
                ) WHERE harness_session_id IS NOT NULL AND resume_token IS NULL`;

                if (!renamed)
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

              if (!renamed) {
                // SAFETY: runs after every resume_token migration so each primary conversation inherits its Thread's engine session.
                yield* sql`INSERT OR IGNORE INTO conversations (id, thread_id, created_at, resume_token, harness_session_cwd)
              SELECT id, id, COALESCE(
                (SELECT MIN(json_extract(event, '$.createdAt')) FROM conversation_events
                  WHERE conversation_id = threads.id),
                NULLIF(last_activity_at, ''),
                ${new Date().toISOString()}
              ), resume_token, harness_session_cwd FROM threads
              WHERE harness_id IS NOT NULL AND id NOT IN (SELECT id FROM conversations)`;
              }
            });

            if (!renamed) yield* renameToMissionsAndThreads;
            const [named] = yield* sql<{ user_version: number }>`PRAGMA user_version`;

            if ((named?.user_version ?? 0) < 9) yield* sql`PRAGMA user_version = 9`;

            // SAFETY: Chef ran only Claude and Pi. Foreign keys are off here, so this does by hand what their ON DELETE clauses would: accounts of removed engines leave with their settings and models, their Missions keep their history and continue on the default Claude account in a fresh session, and their bots move to that account.
            if ((named?.user_version ?? 0) < 10) {
              yield* sql`UPDATE threads SET resume_token = NULL WHERE mission_id IN (
                SELECT id FROM missions WHERE harness_id NOT IN ('claude', 'pi')
                  OR (harness_id IS NOT NULL AND agent_account_id IN (
                    SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi'))))`;

              yield* sql`UPDATE missions SET harness_id = 'claude',
                agent_account_id = (SELECT id FROM agent_accounts
                  WHERE harness_id = 'claude' AND config_directory IS NULL),
                model = NULL, effort = NULL, resume_token = NULL
              WHERE harness_id NOT IN ('claude', 'pi')
                OR (harness_id IS NOT NULL AND agent_account_id IN (
                  SELECT id FROM agent_accounts WHERE harness_id NOT IN ('claude', 'pi')))`;

              yield* sql`UPDATE missions SET agent_account_id = NULL WHERE agent_account_id IN (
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

              yield* sql`PRAGMA user_version = 10`;
            }

            // SAFETY: Pi now runs inside the daemon on Chef's own sessions; Threads that resumed a Pi CLI session in ~/.pi keep their history and continue in a fresh session, since Chef never opens ~/.pi.
            if ((named?.user_version ?? 0) < 11) {
              yield* sql`UPDATE missions SET resume_token = NULL WHERE harness_id = 'pi'`;
              yield* sql`UPDATE threads SET resume_token = NULL WHERE mission_id IN (
                SELECT id FROM missions WHERE harness_id = 'pi')`;

              yield* sql`CREATE TABLE IF NOT EXISTS pi_credentials (
                agent_account_id TEXT NOT NULL REFERENCES agent_accounts(id) ON DELETE CASCADE,
                provider_id TEXT NOT NULL,
                type TEXT NOT NULL CHECK (type IN ('api_key', 'oauth')),
                sealed TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (agent_account_id, provider_id)
              )`;

              yield* sql`PRAGMA user_version = 11`;
            }

            // SAFETY: Pi's MCP tools are named after a server's namespace (its name with - read as _), so two names that share a namespace can't both exist; env and header values, and OAuth state, are only stored sealed.
            if ((named?.user_version ?? 0) < 12) {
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

              yield* sql`PRAGMA user_version = 12`;
            }

            // SAFETY: Chef runs only Pi. Foreign keys are off here, so this does by hand what their ON DELETE clauses would. Every step is idempotent and checks the columns it drops, since a database can reach this version from any earlier shape. Claude Missions keep their history (rewound runs leave it for good) and continue on the default Pi account in a fresh session without a model or effort; their bots and rephrase settings follow; Claude accounts leave with their settings and models; and the columns of plan mode, fast mode, rewind, Claude profiles and CLI runtime settings go.
            if ((named?.user_version ?? 0) < 13) {
              yield* sql`INSERT INTO agent_accounts (id, harness_id, name, enabled)
                SELECT ${randomUUID()}, 'pi', 'Pi', 1
                WHERE NOT EXISTS (SELECT 1 FROM agent_accounts WHERE harness_id = 'pi')`;

              yield* sql`UPDATE threads SET resume_token = NULL WHERE mission_id IN (
                SELECT id FROM missions WHERE harness_id <> 'pi'
                  OR (harness_id IS NOT NULL AND agent_account_id IN (
                    SELECT id FROM agent_accounts WHERE harness_id <> 'pi')))`;

              yield* sql`UPDATE missions SET harness_id = 'pi',
                agent_account_id = (SELECT id FROM agent_accounts WHERE harness_id = 'pi'),
                model = NULL, effort = NULL, resume_token = NULL
              WHERE harness_id <> 'pi'
                OR (harness_id IS NOT NULL AND agent_account_id IN (
                  SELECT id FROM agent_accounts WHERE harness_id <> 'pi'))`;

              yield* sql`UPDATE missions SET agent_account_id = NULL WHERE agent_account_id IN (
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

              yield* sql`DELETE FROM thread_events WHERE EXISTS (
                SELECT 1 FROM thread_events AS rewind, json_each(rewind.event, '$.runIds') AS rewound
                WHERE rewind.thread_id = thread_events.thread_id
                  AND json_extract(rewind.event, '$.type') = 'thread-rewound'
                  AND rewound.value = thread_events.run_id)`;

              yield* sql`DELETE FROM thread_events
                WHERE json_extract(event, '$.type') = 'thread-rewound'`;

              yield* sql`UPDATE thread_events SET event = json_remove(event, '$.plan')
                WHERE json_extract(event, '$.type') = 'approval-requested'
                  AND json_type(event, '$.plan') IS NOT NULL`;

              yield* sql`DROP INDEX IF EXISTS agent_accounts_default`;

              const dropped = [
                ["missions", ["fast_mode", "plan_mode"]],
                ["thread_runs", ["checkpoint"]],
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

              yield* sql`PRAGMA user_version = 13`;
            }

            // SAFETY: Chef keeps exactly one always-on Pi account, so an account can no longer be turned off; stale rephrase JSON keys are ignored on decode.
            if ((named?.user_version ?? 0) < 14) {
              const accountColumnsNow = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(agent_accounts)`).map((column) => column.name);

              if (accountColumnsNow.includes("enabled"))
                yield* sql`ALTER TABLE agent_accounts DROP COLUMN enabled`;

              yield* sql`PRAGMA user_version = 14`;
            }

            // SAFETY: Pi reports wider thinking levels (off, minimal) than Chef's effort stored before, so the effort CHECK on missions and agent_account_settings must accept them. SQLite can't relax a CHECK in place, and better-sqlite3's defensive mode forbids editing sqlite_master, so each table is rebuilt with the widened constraint: a copy carries every row and column across (foreign keys are off here), the old table is dropped, and the copy takes its name back, which other tables' references, written against that name, keep pointing at. No stored effort becomes invalid, so the copy never rejects a row.
            if ((named?.user_version ?? 0) < 15) {
              for (const table of ["missions", "agent_account_settings"] as const) {
                const [existing] = yield* sql<{
                  sql: string;
                }>`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ${table}`;

                if (!existing) continue;

                const widened = existing.sql.replace(
                  /IN \('low', 'medium', 'high', 'xhigh', 'max'\)/g,
                  "IN ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')",
                );

                if (widened === existing.sql) continue;
                const temp = `${table}_migrate`;
                const createTemp = widened.replace(
                  new RegExp(`^CREATE TABLE ("?)${table}\\1`),
                  `CREATE TABLE ${temp}`,
                );

                yield* sql.unsafe(createTemp);
                yield* sql.unsafe(`INSERT INTO ${temp} SELECT * FROM ${table}`);
                yield* sql.unsafe(`DROP TABLE ${table}`);
                yield* sql.unsafe(`ALTER TABLE ${temp} RENAME TO ${table}`);
              }

              yield* sql`PRAGMA user_version = 15`;
            }

            // SAFETY: Auto effort defers the level to a classifier model at run time. It is stored beside the real effort/default_effort level as a boolean, so the EffortLevel CHECK constraints stay as they are. Both columns are additive and guarded by a column-existence check, so a database reaches this shape from any earlier version; missing values default to 0 (off).
            if ((named?.user_version ?? 0) < 16) {
              const missionColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(missions)`).map((column) => column.name);

              if (!missionColumns.includes("effort_auto"))
                yield* sql`ALTER TABLE missions ADD COLUMN effort_auto INTEGER NOT NULL DEFAULT 0
                CHECK (effort_auto IN (0, 1))`;

              const settingsColumnsNow = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(agent_account_settings)`).map((column) => column.name);

              if (!settingsColumnsNow.includes("default_effort_auto"))
                yield* sql`ALTER TABLE agent_account_settings ADD COLUMN default_effort_auto INTEGER NOT NULL DEFAULT 0
                CHECK (default_effort_auto IN (0, 1))`;

              yield* sql`PRAGMA user_version = 16`;
            }

            // SAFETY: the Auto effort ceiling caps how high a classifier model may resolve Auto for a provider. It is additive, guarded by a column-existence check, and absent means the default ceiling (xhigh); the CHECK matches the EffortLevel ladder so no stored value is rejected.
            if ((named?.user_version ?? 0) < 17) {
              const settingsColumnsNow = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(agent_account_settings)`).map((column) => column.name);

              if (!settingsColumnsNow.includes("auto_effort_ceiling"))
                yield* sql`ALTER TABLE agent_account_settings ADD COLUMN auto_effort_ceiling TEXT
                CHECK (auto_effort_ceiling IN ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'))`;

              yield* sql`PRAGMA user_version = 17`;
            }

            // SAFETY: a Mission can start outside any Project, so missions.project_id becomes nullable. SQLite can't drop NOT NULL in place, so the table is rebuilt like version 15: a copy with the relaxed column carries every row across (foreign keys are off here), the old table is dropped, and the copy takes its name back. UNIQUE(id, project_id) and the workspace foreign keys still hold, since a Mission without a Project never has workspaces. The version bump keeps an older Chef, which can't read a Mission without a Project, from opening the database.
            if ((named?.user_version ?? 0) < 18) {
              const [existing] = yield* sql<{
                sql: string;
              }>`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'missions'`;

              const relaxed = existing?.sql.replace(
                /project_id TEXT NOT NULL REFERENCES projects\(id\)/,
                "project_id TEXT REFERENCES projects(id)",
              );

              if (existing && relaxed !== existing.sql) {
                yield* sql.unsafe(
                  relaxed!.replace(
                    /^CREATE TABLE (IF NOT EXISTS )?("?)missions\2/,
                    "CREATE TABLE missions_migrate",
                  ),
                );

                yield* sql.unsafe(`INSERT INTO missions_migrate SELECT * FROM missions`);
                yield* sql.unsafe(`DROP TABLE missions`);
                yield* sql.unsafe(`ALTER TABLE missions_migrate RENAME TO missions`);
              }

              yield* sql`PRAGMA user_version = 18`;
            }

            // SAFETY: an agent's hand-off saved as a task, run in a thread of its own. No foreign keys, so it goes with its Mission by mission_id. The partial unique index backs the workspace lease: at most one edit task of a Mission runs at a time. IF NOT EXISTS and the started_at check carry over the table that pre-release builds of tasks created outside user_version.
            if ((named?.user_version ?? 0) < 19) {
              yield* sql`CREATE TABLE IF NOT EXISTS mission_tasks (
                id TEXT PRIMARY KEY,
                mission_id TEXT NOT NULL,
                thread_id TEXT NOT NULL UNIQUE,
                creator_thread_id TEXT NOT NULL,
                creator_json TEXT NOT NULL,
                assignee_json TEXT NOT NULL,
                above_json TEXT NOT NULL,
                title TEXT NOT NULL,
                brief TEXT NOT NULL,
                access TEXT NOT NULL CHECK (access IN ('edit', 'read')),
                status TEXT NOT NULL CHECK (status IN
                  ('ready', 'running', 'awaiting-approval', 'done', 'failed', 'stopped')),
                result TEXT,
                delivered INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                started_at TEXT
              )`;

              const taskColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(mission_tasks)`).map((column) => column.name);

              if (!taskColumns.includes("started_at"))
                yield* sql`ALTER TABLE mission_tasks ADD COLUMN started_at TEXT`;

              yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS mission_tasks_one_editor
                ON mission_tasks (mission_id)
                WHERE access = 'edit' AND status IN ('running', 'awaiting-approval')`;

              yield* sql`PRAGMA user_version = 19`;
            }

            if ((named?.user_version ?? 0) < 20) {
              yield* sql`UPDATE thread_events SET event = json_set(
                  json_remove(event, '$.taskId', '$.taskThreadId'),
                  '$.type', 'conversation-started',
                  '$.conversationId', json_extract(event, '$.taskId'),
                  '$.conversationThreadId', json_extract(event, '$.taskThreadId'))
                WHERE json_extract(event, '$.type') = 'task-created'`;

              yield* sql`UPDATE bots SET instructions = replace(instructions,
                'Work for another agent goes out as a task with create_task; work that can ship as its own pull request goes to create_mission. Give each agent a self-contained brief with the goal, the relevant files and what done looks like, then end your turn: each task''s result comes back to you when it ends.',
                'Work for another agent goes out as a conversation you start with start_conversation; work that can ship as its own pull request goes to create_mission. Give each agent a self-contained brief with the goal, the relevant files and what done looks like, then end your turn: each conversation''s result comes back to you when it ends.')`;

              yield* sql`PRAGMA user_version = 20`;
            }

            if ((named?.user_version ?? 0) < 21) {
              const ownerColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(missions)`).map((column) => column.name);

              if (!ownerColumns.includes("owner_bot_id"))
                yield* sql`ALTER TABLE missions ADD COLUMN owner_bot_id TEXT`;

              yield* sql`UPDATE missions SET owner_bot_id = NULL`;
              yield* sql`PRAGMA user_version = 21`;
            }

            const existing = (yield* sql<{ name: string }>`SELECT name FROM sqlite_master
              WHERE type = 'table' AND name IN ('mission_tasks', 'agent_conversations')`).map(
              (table) => table.name,
            );

            if (!existing.includes("agent_conversations") && existing.includes("mission_tasks"))
              yield* sql`ALTER TABLE mission_tasks RENAME TO agent_conversations`;
            else if (existing.includes("mission_tasks")) {
              yield* sql`INSERT OR IGNORE INTO agent_conversations (id, mission_id, thread_id,
                  creator_thread_id, creator_json, assignee_json, above_json, title, brief, access,
                  status, result, delivered, created_at, started_at)
                SELECT id, mission_id, thread_id, creator_thread_id, creator_json, assignee_json,
                  above_json, title, brief, access, status, result, delivered, created_at, started_at
                FROM mission_tasks`;

              yield* sql`DROP TABLE mission_tasks`;
            }

            yield* sql`DROP INDEX IF EXISTS mission_tasks_one_editor`;
            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS agent_conversations_one_editor
              ON agent_conversations (mission_id)
              WHERE access = 'edit' AND status IN ('running', 'awaiting-approval')`;

            // SAFETY: YOLO is stored beside approval_mode as a boolean, with approval_mode kept at 'auto', so the column's CHECK (ask, auto) stays as it is and a build without YOLO reads the mission as auto. Idempotent and outside user_version, so it never competes for a version number with another branch.
            const missionColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(missions)`).map((column) => column.name);

            if (!missionColumns.includes("approval_yolo"))
              yield* sql`ALTER TABLE missions ADD COLUMN approval_yolo INTEGER NOT NULL DEFAULT 0
                CHECK (approval_yolo IN (0, 1))`;

            // SAFETY: the Mission whose agent started this one. No foreign key: deleting the parent clears the column by hand, so its children stay as top-level Missions. Additive, nullable, idempotent and outside user_version, so a build without it ignores the column and it never competes for a version number with another branch.
            if (!missionColumns.includes("parent_mission_id"))
              yield* sql`ALTER TABLE missions ADD COLUMN parent_mission_id TEXT`;

            // SAFETY: a run's checkpoint is where its engine session stood when it ended, so rewinding the thread can resume the session there. Version 13 dropped the column with the engines that wrote it; Pi writes it again. Idempotent and after every versioned step, so no earlier step drops it again and it never competes for a version number with another branch.
            const runColumnsNow = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(thread_runs)`).map((column) => column.name);

            if (!runColumnsNow.includes("checkpoint"))
              yield* sql`ALTER TABLE thread_runs ADD COLUMN checkpoint TEXT`;

            // SAFETY: a thread's name is NULL until generated or set by the user, and the UI numbers unnamed threads. Additive, idempotent and outside user_version, so it never competes for a version number with another branch.
            const threadNameColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(threads)`).map((column) => column.name);

            if (!threadNameColumns.includes("name"))
              yield* sql`ALTER TABLE threads ADD COLUMN name TEXT`;

            // SAFETY: idempotent and outside user_version, like devices, and created after the rename to Missions and Threads, which would otherwise rename its columns. A bot's engine session in a thread; it has no foreign keys, so it goes with its Mission by mission_id and with a rewind by thread_id.
            yield* sql`CREATE TABLE IF NOT EXISTS thread_agent_sessions (
              thread_id TEXT NOT NULL,
              bot_id TEXT NOT NULL,
              mission_id TEXT NOT NULL,
              session_id TEXT NOT NULL,
              cwd TEXT NOT NULL,
              PRIMARY KEY (thread_id, bot_id)
            )`;

            yield* sql`CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY,
              email TEXT NOT NULL,
              name TEXT NOT NULL,
              password_hash TEXT NOT NULL,
              role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
              created_at TEXT NOT NULL,
              removed_at TEXT
            )`;

            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS users_active_email
              ON users (lower(email)) WHERE removed_at IS NULL`;

            yield* sql`CREATE TABLE IF NOT EXISTS user_invites (
              id TEXT PRIMARY KEY,
              email TEXT NOT NULL,
              role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
              secret_hash TEXT NOT NULL UNIQUE,
              created_at TEXT NOT NULL
            )`;

            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS user_invites_email ON user_invites (lower(email))`;

            const deviceTableColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(devices)`).map((column) => column.name);

            if (!deviceTableColumns.includes("user_id"))
              yield* sql`ALTER TABLE devices ADD COLUMN user_id TEXT REFERENCES users(id)`;

            if (!missionColumns.includes("created_by"))
              yield* sql`ALTER TABLE missions ADD COLUMN created_by TEXT`;

            const draftColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(drafts)`).map((column) => column.name);

            if (!draftColumns.includes("created_by"))
              yield* sql`ALTER TABLE drafts ADD COLUMN created_by TEXT`;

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

  const saveWorkspaces = (mission: Mission) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      for (const workspace of mission.workspaces)
        yield* sql`INSERT INTO mission_workspaces (mission_id, project_id, repository_id, branch, workspace_path)
        VALUES (${mission.id}, ${mission.projectId}, ${workspace.repositoryId}, ${workspace.branch}, ${workspace.workspacePath})`;
    });

  const ensurePrimaryThread = (missionId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT OR IGNORE INTO threads
        (id, mission_id, created_at, last_activity_at, last_read_at)
      SELECT id, id, ${new Date().toISOString()}, last_activity_at, last_read_at FROM missions
      WHERE id = ${missionId} AND harness_id IS NOT NULL`;
    });

  const decodeThreadName = (input: string) =>
    Effect.try({
      try: () => Schema.decodeUnknownSync(ThreadName)(input.trim()),
      catch: () => new Error("Thread name must be nonblank"),
    });

  const otherAdmin = (userId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const rows = yield* sql`SELECT id FROM users
        WHERE role = 'admin' AND removed_at IS NULL AND id != ${userId} LIMIT 1`;

      return rows.length > 0;
    });

  const threadOwner = (threadId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [row] = yield* sql<{ missionId: string }>`SELECT mission_id AS missionId FROM threads
      WHERE id = ${threadId}
      UNION ALL SELECT id AS missionId FROM missions WHERE id = ${threadId} AND harness_id IS NOT NULL
      LIMIT 1`;

      return row?.missionId ?? null;
    });

  const conversationColumns = `id, mission_id AS missionId, thread_id AS threadId,
    creator_thread_id AS creatorThreadId, creator_json AS creator, assignee_json AS assignee,
    above_json AS above, title, brief, access, status, result, created_at AS createdAt,
    started_at AS startedAt`;

  type ConversationRow = {
    id: string;
    missionId: string;
    threadId: string;
    creatorThreadId: string;
    creator: string;
    assignee: string;
    above: string;
    title: string;
    brief: string;
    access: string;
    status: string;
    result: string | null;
    createdAt: string;
    startedAt: string | null;
  };

  const decodeConversation = ({ creator, assignee, above, ...row }: ConversationRow) =>
    Schema.decodeUnknownSync(AgentConversation)({
      ...row,
      creator: JSON.parse(creator),
      assignee: JSON.parse(assignee),
      above: JSON.parse(above),
    });

  const readConversations = (where: Statement.Fragment) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const rows =
        yield* sql<ConversationRow>`SELECT ${sql.unsafe(conversationColumns)} FROM agent_conversations
        WHERE ${where} ORDER BY created_at, rowid`;

      return rows.map(decodeConversation);
    });

  const insertThreadEvent = (input: ThreadEventInput) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [run] = yield* sql<{
        status: string;
        parentRunId: string | null;
        threadId: string;
      }>`SELECT status, parent_run_id AS parentRunId, thread_id AS threadId
      FROM thread_runs WHERE id = ${input.runId} AND mission_id = ${input.missionId}`;

      if (!run || !["preparing", "running", "awaiting-approval"].includes(run.status))
        return yield* Effect.fail(new Error("Invalid thread event transition"));

      const [last] = yield* sql<{ sequence: number }>`SELECT COALESCE(MAX(sequence), 0) AS sequence
      FROM thread_events WHERE thread_id = ${run.threadId}`;

      const event = Schema.decodeUnknownSync(ThreadEvent)({
        ...input,
        sequence: (last?.sequence ?? 0) + 1,
        createdAt: new Date().toISOString(),
      });

      yield* sql`INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event)
      VALUES (${event.missionId}, ${run.threadId}, ${event.runId}, ${event.sequence}, ${JSON.stringify(event)})`;

      if (event.type === "run-status") {
        yield* sql`UPDATE thread_runs SET status = ${event.status} WHERE id = ${event.runId}`;

        // SAFETY: activity marks a thread unread and drives the update sound and notification, so only a finished root run's output or a pending decision counts; starting, thinking, cancelling and child runs ending stay silent.
        const produced =
          run.parentRunId === null && (event.status === "completed" || event.status === "failed");

        if (produced)
          yield* sql`UPDATE missions SET last_activity_at = ${event.createdAt} WHERE id = ${event.missionId}`;

        if (produced || event.status === "awaiting-approval")
          yield* sql`UPDATE threads SET last_activity_at = ${event.createdAt} WHERE id = ${run.threadId}`;
      }

      return event;
    });

  const insertUserMessage = (
    missionId: string,
    runId: string,
    prompt: string,
    requested: ThreadRunContext,
    author?: Author,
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
        WHERE id = ${attachmentId} AND mission_id IS NULL`;

        if (!row) return yield* Effect.fail(new AttachmentUnavailableError());
        yield* sql`UPDATE attachments SET mission_id = ${missionId} WHERE id = ${attachmentId}`;
        attachments.push(Schema.decodeUnknownSync(MessageAttachment)(row));
      }

      const context: MessageContext = messageContext(requested, attachments);
      const messageId = randomUUID();
      const events: ThreadEvent[] = [];

      for (const event of [
        context.mentions.length || context.attachments.length || context.recipients
          ? { type: "message-start" as const, messageId, role: "user" as const, context }
          : { type: "message-start" as const, messageId, role: "user" as const },
        { type: "message-delta" as const, messageId, text: prompt },
        { type: "message-end" as const, messageId },
      ])
        events.push(
          yield* insertThreadEvent(
            author && event.type === "message-start"
              ? { ...event, author, missionId, runId }
              : { ...event, missionId, runId },
          ),
        );

      return events;
    });

  const readAgentAccountSettings = (agentAccountIds: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const runtimes = yield* sql<{
        agentAccountId: string;
        defaultModel: string | null;
        defaultEffort: string | null;
        defaultEffortAuto: number;
        autoEffortCeiling: string | null;
        titleModel: string | null;
      }>`SELECT agent_account_id AS agentAccountId, default_model AS defaultModel,
          default_effort AS defaultEffort, default_effort_auto AS defaultEffortAuto,
          auto_effort_ceiling AS autoEffortCeiling, title_model AS titleModel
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

          // SAFETY: the ceiling column is optional on AgentAccountSettings; spread it only when set so an absent value stays absent (decoding undefined would add a key that round-trip and equality checks do not expect).
          const ceiling = row?.autoEffortCeiling
            ? { autoEffortCeiling: row.autoEffortCeiling }
            : undefined;

          return {
            agentAccountId,
            defaultModel: row?.defaultModel ?? null,
            defaultEffort: row?.defaultEffort ?? null,
            defaultEffortAuto: row?.defaultEffortAuto === 1,
            ...ceiling,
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
            yield* sql`SELECT project_id AS lastProjectId, mission_id AS lastMissionId FROM navigation WHERE singleton = 1`;

          const disabledForgeHosts =
            yield* sql`SELECT provider, hostname FROM disabled_forge_hosts ORDER BY provider, hostname`;

          const [rephrase] = yield* sql<{
            settings: string;
          }>`SELECT settings FROM rephrase_settings WHERE singleton = 1`;

          const threadSettings = yield* readThreadSettings;

          const agentAccounts = yield* sql<{
            id: string;
            harnessId: string;
            name: string;
          }>`SELECT id, harness_id AS harnessId, name FROM agent_accounts ORDER BY name, id`;

          const missions = yield* sql<{
            id: string;
            projectId: string | null;
            name: string;
            mode: string;
            harnessId: string | null;
            agentAccountId: string | null;
            model: string | null;
            effort: string | null;
            effortAuto: number;
            approvalMode: string;
            approvalYolo: number;
            lastActivityAt: string;
            lastReadAt: string | null;
            archivedAt: string | null;
            parentMissionId: string | null;
            createdBy: string | null;
            ownerBotId: string | null;
          }>`
            SELECT id, project_id AS projectId, name, mode, harness_id AS harnessId,
              agent_account_id AS agentAccountId, model, effort, effort_auto AS effortAuto,
              approval_mode AS approvalMode, approval_yolo AS approvalYolo,
              last_activity_at AS lastActivityAt,
              last_read_at AS lastReadAt, archived_at AS archivedAt,
              parent_mission_id AS parentMissionId, created_by AS createdBy,
              owner_bot_id AS ownerBotId
            FROM missions ORDER BY name, id`;

          const threads =
            yield* sql`SELECT id, mission_id AS missionId, name, created_at AS createdAt,
              last_activity_at AS lastActivityAt, last_read_at AS lastReadAt
            FROM threads ORDER BY mission_id, created_at, id`;

          const workspaces = yield* sql<{
            missionId: string;
            repositoryId: string;
            branch: string | null;
            workspacePath: string;
          }>`
            SELECT mission_id AS missionId, repository_id AS repositoryId, branch, workspace_path AS workspacePath
            FROM mission_workspaces ORDER BY mission_id, repository_id`;

          const byMission = new Map<string, MissionWorkspace[]>();

          for (const { missionId, ...workspace } of workspaces) {
            const items = byMission.get(missionId) ?? [];
            items.push(workspace);
            byMission.set(missionId, items);
          }

          const sessions =
            yield* sql`SELECT id, mission_id AS missionId, repository_id AS repositoryId, kind,
            execution_id AS executionId, status, exit_code AS exitCode FROM sessions ORDER BY rowid`;

          const diffSessions = yield* sql<{
            id: string;
            missionId: string;
            repositoryId: string;
            path: string | null;
            staged: number;
          }>`SELECT id, mission_id AS missionId, repository_id AS repositoryId, path, staged
            FROM diff_sessions ORDER BY rowid`;

          const drafts = yield* sql<{
            id: string;
            projectId: string;
            title: string;
            body: string;
            createdAt: string;
            updatedAt: string;
            launchedMissionId: string | null;
            launchedAt: string | null;
            createdBy: string | null;
          }>`SELECT id, project_id AS projectId, title, body,
              created_at AS createdAt, updated_at AS updatedAt,
              launched_mission_id AS launchedMissionId, launched_at AS launchedAt,
              created_by AS createdBy
            FROM drafts ORDER BY created_at DESC, id`;

          const [brigade] = yield* sql<{
            defaultBotId: string | null;
          }>`SELECT default_bot_id AS defaultBotId FROM brigade_settings WHERE singleton = 1`;

          const agentConversations = (yield* readConversations(sql`1 = 1`)).map(
            Struct.omit(["brief", "result"]),
          );

          return {
            bots: yield* readBots,
            defaultBotId: brigade?.defaultBotId ?? null,
            agentConversations,
            drafts: Schema.decodeUnknownSync(Schema.Array(Draft))(drafts),
            machine,
            agentAccounts: Schema.decodeUnknownSync(Schema.Array(AgentAccount))(agentAccounts),
            missions: Schema.decodeUnknownSync(Schema.Array(Mission))(
              missions.map(({ effortAuto, approvalMode, approvalYolo, ...mission }) => ({
                ...mission,
                effortAuto: effortAuto === 1,
                // SAFETY: the flag only widens a mission stored as auto; a build without YOLO that set it back to ask stays ask.
                approvalMode: approvalYolo === 1 && approvalMode === "auto" ? "yolo" : approvalMode,
                workspaces: byMission.get(mission.id) ?? [],
              })),
            ),
            threads: Schema.decodeUnknownSync(Schema.Array(Thread))(threads),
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
                lastMissionId: Schema.NullOr(MissionId),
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
            threadSettings,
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
    threadSettings: () => runtime.runPromise(readThreadSettings),
    setThreadSettings: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const settings = Schema.encodeSync(Schema.fromJsonString(ThreadSettings))(
            Schema.decodeUnknownSync(ThreadSettings)(input),
          );

          yield* sql`INSERT INTO thread_settings (singleton, settings) VALUES (1, ${settings})
            ON CONFLICT(singleton) DO UPDATE SET settings = excluded.settings`;
        }),
      ),
    setAgentAccountDefault: (agentAccountId, model, effort, effortAuto) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`INSERT INTO agent_account_settings (agent_account_id, default_model, default_effort, default_effort_auto)
            SELECT id, ${model}, ${effort}, ${effortAuto ? 1 : 0} FROM agent_accounts WHERE id = ${agentAccountId}
            ON CONFLICT(agent_account_id) DO UPDATE SET default_model = excluded.default_model,
              default_effort = excluded.default_effort,
              default_effort_auto = excluded.default_effort_auto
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
    setAgentAccountAutoEffortCeiling: (agentAccountId, ceiling) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`INSERT INTO agent_account_settings (agent_account_id, auto_effort_ceiling)
            SELECT id, ${ceiling} FROM agent_accounts WHERE id = ${agentAccountId}
            ON CONFLICT(agent_account_id) DO UPDATE SET auto_effort_ceiling = excluded.auto_effort_ceiling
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
    piPackages: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ source: string }>`SELECT source FROM pi_packages
            ORDER BY installed_at, source`;

          return rows.map(({ source }) => source);
        }),
      ),
    addPiPackage: (source, replacing) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              for (const replaced of replacing)
                yield* sql`DELETE FROM pi_packages WHERE source = ${replaced}`;

              yield* sql`INSERT OR IGNORE INTO pi_packages (source, installed_at)
                VALUES (${source}, ${new Date().toISOString()})`;
            }),
          );
        }),
      ),
    removePiPackage: (source) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`DELETE FROM pi_packages WHERE source = ${source}`;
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
              const missions = sql<{
                id: string;
              }>`SELECT id FROM missions WHERE project_id = ${projectId}`;

              const busy = yield* sql`SELECT 1 FROM thread_runs
                WHERE mission_id IN (${missions})
                  AND status IN ('preparing', 'running', 'awaiting-approval')
                UNION ALL SELECT 1 FROM sessions
                WHERE mission_id IN (${missions}) AND status = 'running' LIMIT 1`;

              if (busy.length > 0) return { status: "busy" as const };
              const missionIds = (yield* missions).map((row) => row.id);
              const attachmentIds = (yield* sql<{ id: string }>`SELECT id FROM attachments
                WHERE mission_id IN (${missions})`).map((row) => row.id);

              yield* sql`UPDATE navigation SET project_id = NULL, mission_id = NULL
                WHERE project_id = ${projectId} OR mission_id IN (${missions})`;

              yield* sql`DELETE FROM terminal_events WHERE session_id IN (
                SELECT id FROM sessions WHERE mission_id IN (${missions}))`;

              yield* sql`DELETE FROM sessions WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM diff_sessions WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM thread_agent_sessions WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM agent_conversations WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM thread_events WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM thread_runs WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM threads WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM attachments WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM mission_workspaces WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM drafts WHERE project_id = ${projectId}`;
              yield* sql`UPDATE missions SET parent_mission_id = NULL
                WHERE parent_mission_id IN (${missions})`;

              yield* sql`DELETE FROM missions WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM repositories WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM projects WHERE id = ${projectId}`;

              return { status: "deleted" as const, missionIds, attachmentIds };
            }),
          );
        }),
      ),
    updateMission: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const mission = Schema.decodeUnknownSync(Mission)(input);
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const [existing] =
                yield* sql`SELECT id FROM missions WHERE id = ${mission.id} AND project_id IS ${mission.projectId}`;

              if (!existing)
                return yield* Effect.fail(new Error("Mission no longer belongs to this Project"));

              yield* sql`UPDATE missions SET name = ${mission.name}
                WHERE id = ${mission.id} AND name = ${defaultMissionName}`;

              yield* sql`DELETE FROM mission_workspaces WHERE mission_id = ${mission.id}`;
              yield* saveWorkspaces(mission);
            }),
          );
        }),
      ),
    renameMission: (missionId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const name = yield* Effect.try({
            try: () => Schema.decodeUnknownSync(Mission.fields.name)(input.trim()),
            catch: () => new Error("Mission name must be nonblank"),
          });

          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`UPDATE missions SET name = ${name} WHERE id = ${missionId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    nameMission: (missionId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const name = yield* Effect.try({
            try: () => Schema.decodeUnknownSync(Mission.fields.name)(input.trim()),
            catch: () => new Error("Mission name must be nonblank"),
          });

          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE missions SET name = ${name}
            WHERE id = ${missionId} AND name = ${defaultMissionName} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    setMissionArchived: (missionId, archived) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const rows = archived
                ? yield* sql`UPDATE missions SET archived_at = COALESCE(archived_at, ${new Date().toISOString()})
                    WHERE id = ${missionId} RETURNING id`
                : yield* sql`UPDATE missions SET archived_at = NULL WHERE id = ${missionId} RETURNING id`;

              if (archived)
                yield* sql`UPDATE navigation SET mission_id = NULL
                  WHERE singleton = 1 AND mission_id = ${missionId}`;

              return rows.length !== 0;
            }),
          );
        }),
      ),
    restoreArchivedMissions: (missionIds) =>
      runtime.runPromise(
        Effect.gen(function* () {
          if (missionIds.length === 0) return [];
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const rows = yield* sql<{ id: string }>`UPDATE missions SET archived_at = NULL
                WHERE id IN ${sql.in(missionIds)} AND archived_at IS NOT NULL RETURNING id`;

              return rows.map((row) => row.id);
            }),
          );
        }),
      ),
    deleteMissions: (candidates, scope) =>
      runtime.runPromise(
        Effect.gen(function* () {
          if (candidates.length === 0) return { missionIds: [], attachmentIds: [] };
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const missionIds = (yield* sql<{ id: string }>`SELECT id FROM missions
                WHERE id IN ${sql.in(candidates)}
                  AND (${scope} = 'any' OR (archived_at IS NOT NULL
                    AND id NOT IN (SELECT mission_id FROM thread_runs
                      WHERE status IN ('preparing', 'running', 'awaiting-approval'))
                    AND id NOT IN (SELECT mission_id FROM sessions WHERE status = 'running')))`).map(
                (row) => row.id,
              );

              if (missionIds.length === 0) return { missionIds, attachmentIds: [] };
              const missions = sql.in(missionIds);
              const attachmentIds = (yield* sql<{ id: string }>`SELECT id FROM attachments
                WHERE mission_id IN ${missions}`).map((row) => row.id);

              yield* sql`UPDATE navigation SET mission_id = NULL WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM terminal_events WHERE session_id IN (
                SELECT id FROM sessions WHERE mission_id IN ${missions})`;

              yield* sql`DELETE FROM sessions WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM diff_sessions WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM thread_agent_sessions WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM agent_conversations WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM thread_events WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM thread_runs WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM threads WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM attachments WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM mission_workspaces WHERE mission_id IN ${missions}`;
              yield* sql`UPDATE drafts SET launched_mission_id = NULL
                WHERE launched_mission_id IN ${missions}`;

              yield* sql`UPDATE missions SET parent_mission_id = NULL
                WHERE parent_mission_id IN ${missions}`;

              yield* sql`DELETE FROM missions WHERE id IN ${missions}`;

              return { missionIds, attachmentIds };
            }),
          );
        }),
      ),
    setMissionRead: (missionId, read) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const missions = read
                ? yield* sql`UPDATE missions SET last_read_at = last_activity_at
                    WHERE id = ${missionId} AND last_read_at IS NOT last_activity_at RETURNING id`
                : yield* sql`UPDATE missions SET last_read_at = NULL
                    WHERE id = ${missionId} AND last_read_at IS NOT NULL RETURNING id`;

              const threads = read
                ? yield* sql`UPDATE threads SET last_read_at = last_activity_at
                    WHERE mission_id = ${missionId} AND last_read_at IS NOT last_activity_at RETURNING id`
                : yield* sql`UPDATE threads SET last_read_at = NULL WHERE id = (
                    SELECT id FROM threads WHERE mission_id = ${missionId}
                    ORDER BY last_activity_at DESC, id LIMIT 1) AND last_read_at IS NOT NULL RETURNING id`;

              if (missions.length !== 0 || threads.length !== 0) return "changed" as const;

              const exists = yield* sql`SELECT 1 FROM missions WHERE id = ${missionId}`;

              return exists.length !== 0 ? ("unchanged" as const) : ("missing" as const);
            }),
          );
        }),
      ),
    setThreadRead: (threadId, read) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = read
            ? yield* sql`UPDATE threads SET last_read_at = last_activity_at
                WHERE id = ${threadId} AND last_read_at IS NOT last_activity_at RETURNING id`
            : yield* sql`UPDATE threads SET last_read_at = NULL
                WHERE id = ${threadId} AND last_read_at IS NOT NULL RETURNING id`;

          if (rows.length !== 0) return "changed" as const;

          const exists = yield* sql`SELECT 1 FROM threads WHERE id = ${threadId}`;

          return exists.length !== 0 ? ("unchanged" as const) : ("missing" as const);
        }),
      ),
    renameThread: (threadId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const name = yield* decodeThreadName(input);
          const sql = yield* SqlClient.SqlClient;
          const missionId = yield* threadOwner(threadId);

          if (missionId === threadId) yield* ensurePrimaryThread(missionId);
          const rows =
            yield* sql`UPDATE threads SET name = ${name} WHERE id = ${threadId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    nameThread: (threadId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const name = yield* decodeThreadName(input);
          const sql = yield* SqlClient.SqlClient;
          const missionId = yield* threadOwner(threadId);

          if (missionId === threadId) yield* ensurePrimaryThread(missionId);
          const rows = yield* sql`UPDATE threads SET name = ${name}
            WHERE id = ${threadId} AND name IS NULL RETURNING id`;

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
            (id, project_id, title, body, created_at, updated_at, created_by)
            SELECT ${id}, id, ${draft.title}, ${draft.body}, ${now}, ${now}, ${input.createdBy}
            FROM projects WHERE id = ${input.projectId} AND archived_at IS NULL
            RETURNING id`;

          return rows.length === 0 ? null : id;
        }),
      ),
    draftCreator: (draftId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            createdBy: string | null;
          }>`SELECT created_by AS createdBy FROM drafts WHERE id = ${draftId}`;

          return row ?? null;
        }),
      ),
    updateDraft: (draftId, input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const draft = decodeDraftContent(input);
          const sql = yield* SqlClient.SqlClient;
          const changed = yield* sql`UPDATE drafts SET title = ${draft.title}, body = ${draft.body},
              updated_at = ${new Date().toISOString()}
            WHERE id = ${draftId} AND (title IS NOT ${draft.title} OR body IS NOT ${draft.body})
            RETURNING id`;

          if (changed.length !== 0) return true;
          const unchanged = yield* sql`SELECT id FROM drafts WHERE id = ${draftId}`;

          return unchanged.length !== 0;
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
    markDraftLaunched: (draftId, missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE drafts SET launched_mission_id = missions.id,
              launched_at = ${new Date().toISOString()}
            FROM missions
            WHERE drafts.id = ${draftId} AND missions.id = ${missionId}
              AND missions.project_id = drafts.project_id
            RETURNING drafts.id`;

          return rows.length !== 0;
        }),
      ),
    beginThreadRun: (
      input,
      runId,
      prompt,
      create,
      requested,
      threadId = input.id,
      delivers = [],
      author,
    ) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const mission = Schema.decodeUnknownSync(Mission)(input);
            const yolo = mission.approvalMode === "yolo";
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              Effect.gen(function* () {
                const [account] = yield* sql<{ id: string }>`SELECT id FROM agent_accounts
              WHERE id = ${mission.agentAccountId} AND harness_id = ${mission.harnessId}`;

                if (!account)
                  return yield* Effect.fail(
                    new Error("The Mission's account is missing or belongs to another harness"),
                  );

                if (create) {
                  yield* sql`INSERT INTO missions
                (id, project_id, name, mode, harness_id, agent_account_id, model, effort, effort_auto, approval_mode,
                  approval_yolo, layout_json, last_activity_at, last_read_at, archived_at, parent_mission_id,
                  created_by, owner_bot_id)
              VALUES (${mission.id}, ${mission.projectId}, ${mission.name}, ${mission.mode}, ${mission.harnessId},
                ${mission.agentAccountId}, ${mission.model}, ${mission.effort}, ${mission.effortAuto ? 1 : 0},
                ${yolo ? "auto" : mission.approvalMode}, ${yolo ? 1 : 0},
                ${legacyLayoutJson}, ${mission.lastActivityAt}, ${mission.lastReadAt},
                ${mission.archivedAt}, ${mission.parentMissionId}, ${mission.createdBy ?? null},
                (SELECT id FROM bots WHERE id = ${mission.ownerBotId} AND archived_at IS NULL))`;

                  yield* saveWorkspaces(mission);
                } else {
                  const [existing] = yield* sql<{
                    projectId: string | null;
                    harnessId: string | null;
                    agentAccountId: string | null;
                  }>`SELECT project_id AS projectId, harness_id AS harnessId, agent_account_id AS agentAccountId
                FROM missions WHERE id = ${mission.id}`;

                  if (
                    !existing ||
                    existing.projectId !== mission.projectId ||
                    existing.harnessId !== mission.harnessId ||
                    existing.agentAccountId !== mission.agentAccountId
                  )
                    return yield* Effect.fail(
                      new Error("Mission no longer belongs to this Project, harness or account"),
                    );

                  const now = new Date().toISOString();

                  yield* sql`UPDATE missions SET model = ${mission.model}, effort = ${mission.effort},
                    effort_auto = ${mission.effortAuto ? 1 : 0},
                    approval_mode = ${yolo ? "auto" : mission.approvalMode},
                    approval_yolo = ${yolo ? 1 : 0},
                    last_activity_at = ${now}, last_read_at = ${now}
                    WHERE id = ${mission.id}`;
                }

                yield* ensurePrimaryThread(mission.id);
                const [thread] = yield* sql<{
                  missionId: string;
                }>`SELECT mission_id AS missionId FROM threads WHERE id = ${threadId}`;

                if (thread?.missionId !== mission.id)
                  return yield* Effect.fail(
                    new Error("This conversation no longer belongs to the Mission"),
                  );

                yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status)
                VALUES (${runId}, ${mission.id}, ${threadId}, 'preparing')`;

                const started = new Date().toISOString();

                yield* sql`UPDATE threads SET last_activity_at = ${started}, last_read_at = ${started}
                  WHERE id = ${threadId}`;

                if (delivers.length > 0)
                  yield* sql`UPDATE agent_conversations SET delivered = 1
                    WHERE id IN ${sql.in(delivers)} AND creator_thread_id = ${threadId}`;

                return [
                  ...(yield* insertUserMessage(mission.id, runId, prompt, requested, author)),
                  yield* insertThreadEvent({
                    type: "run-status",
                    status: "preparing",
                    message: "Preparing Project context…",
                    missionId: mission.id,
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
    appendUserMessage: (missionId, runId, prompt, requested, author) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              insertUserMessage(missionId, runId, prompt, requested, author),
            );
          }),
        )
        .then(
          Exit.match({
            onSuccess: (events) => events,
            onFailure: (cause) => Promise.reject(Cause.squash(cause)),
          }),
        ),
    stageAttachment: (attachment, missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const staged = Schema.decodeUnknownSync(MessageAttachment)(attachment);

          yield* sql`INSERT INTO attachments (id, mission_id, name, media_type, size, created_at)
          VALUES (${staged.id}, ${missionId ?? null}, ${staged.name}, ${staged.mediaType}, ${staged.size}, ${new Date().toISOString()})`;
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
          WHERE id = ${attachmentId} AND mission_id IS NULL`;

          return row ? Schema.decodeUnknownSync(MessageAttachment)(row) : null;
        }),
      ),
    missionAttachment: (missionId, attachmentId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            id: string;
            name: string;
            mediaType: string;
            size: number;
          }>`SELECT id, name, media_type AS mediaType, size FROM attachments
          WHERE id = ${attachmentId} AND mission_id = ${missionId}`;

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
              WHERE mission_id IS NULL AND created_at < ${stagedBefore.toISOString()}`;

              const known = new Set(
                (yield* sql<{ id: string }>`SELECT id FROM attachments`).map((row) => row.id),
              );

              return storedIds.filter((id) => !known.has(id));
            }),
          );
        }),
      ),
    appendThreadEvent: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(insertThreadEvent(input));
        }),
      ),
    beginChildRun: (missionId, parentRunId, runId, mission, tools, participation = {}) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [parent] = yield* sql<{
                status: string;
                threadId: string;
              }>`SELECT status, thread_id AS threadId FROM thread_runs
              WHERE id = ${parentRunId} AND mission_id = ${missionId} AND parent_run_id IS NULL`;

              if (!parent || !["running", "awaiting-approval"].includes(parent.status))
                return yield* Effect.fail(new Error("The delegating run is no longer active"));

              yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status, parent_run_id)
              VALUES (${runId}, ${missionId}, ${parent.threadId}, 'running', ${parentRunId})`;

              return [
                yield* insertThreadEvent({
                  missionId,
                  runId,
                  type: "run-started",
                  parentRunId,
                  mission,
                  tools: [...tools],
                  ...participation,
                }),
                yield* insertThreadEvent({
                  missionId,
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
    createThread: (missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const threadId = randomUUID();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [mission] = yield* sql`SELECT id FROM missions WHERE id = ${missionId}`;

              if (!mission) return yield* Effect.fail(new Error("Mission no longer exists"));
              yield* ensurePrimaryThread(missionId);
              const now = new Date().toISOString();

              yield* sql`INSERT INTO threads (id, mission_id, created_at, last_activity_at, last_read_at)
              VALUES (${threadId}, ${missionId}, ${now}, ${now}, ${now})`;

              return threadId;
            }),
          );
        }),
      ),
    threadMission: (threadId) => runtime.runPromise(threadOwner(threadId)),
    missionThreads: (missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ id: string }>`SELECT id FROM threads
          WHERE mission_id = ${missionId} ORDER BY id <> mission_id, created_at, id`;

          const [agent] =
            yield* sql`SELECT 1 FROM missions WHERE id = ${missionId} AND harness_id IS NOT NULL`;

          return !agent || rows.some((row) => row.id === missionId)
            ? rows.map((row) => row.id)
            : [missionId, ...rows.map((row) => row.id)];
        }),
      ),
    threadReplay: (threadId, after) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              if ((yield* threadOwner(threadId)) === null)
                return yield* Effect.fail(new Error("Thread no longer exists"));

              const [last] = yield* sql<{
                sequence: number;
              }>`SELECT COALESCE(MAX(sequence), 0) AS sequence FROM thread_events
              WHERE thread_id = ${threadId}`;

              const watermark = last?.sequence ?? 0;

              if (!Number.isSafeInteger(after) || after < 0 || after > watermark)
                return yield* Effect.fail(new Error("Invalid thread replay cursor"));

              const rows = yield* sql<{ event: string }>`SELECT event FROM thread_events
          WHERE thread_id = ${threadId} AND sequence > ${after} ORDER BY sequence LIMIT 128`;

              const events = rows.map((row) =>
                Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(row.event),
              );

              return { events, cursor: events.at(-1)?.sequence ?? after, watermark };
            }),
          );
        }),
      ),
    threadSession: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if ((yield* threadOwner(threadId)) === null)
            return yield* Effect.fail(new Error("Thread no longer exists"));

          const [thread] = yield* sql<{
            sessionId: string | null;
            cwd: string | null;
            resumeAt: string | null;
          }>`SELECT json_extract(resume_token, '$.value') AS sessionId,
            json_extract(resume_token, '$.cwd') AS cwd,
            json_extract(resume_token, '$.resumeAt') AS resumeAt
            FROM threads WHERE id = ${threadId}`;

          return thread?.sessionId
            ? { sessionId: thread.sessionId, cwd: thread.cwd, resumeAt: thread.resumeAt }
            : null;
        }),
      ),
    setThreadSession: (threadId, sessionId, cwd) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* ensurePrimaryThread(threadId);
          yield* sql`UPDATE threads SET resume_token = json_object(
              'engine', (SELECT harness_id FROM missions WHERE missions.id = threads.mission_id),
              'value', ${sessionId}, 'cwd', ${cwd}
            ) WHERE id = ${threadId}`;
        }),
      ),
    agentSession: (threadId, botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            sessionId: string;
            cwd: string;
          }>`SELECT session_id AS sessionId, cwd FROM thread_agent_sessions
            WHERE thread_id = ${threadId} AND bot_id = ${botId}`;

          return row ?? null;
        }),
      ),
    setAgentSession: (threadId, botId, sessionId, cwd) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const missionId = yield* threadOwner(threadId);

          if (missionId === null) return yield* Effect.fail(new Error("Thread no longer exists"));

          yield* sql`INSERT INTO thread_agent_sessions (thread_id, bot_id, mission_id, session_id, cwd)
            VALUES (${threadId}, ${botId}, ${missionId}, ${sessionId}, ${cwd})
            ON CONFLICT(thread_id, bot_id) DO UPDATE SET session_id = excluded.session_id,
              cwd = excluded.cwd`;
        }),
      ),
    setRunCheckpoint: (runId, sessionId, checkpoint) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`UPDATE thread_runs SET checkpoint = json_object(
              'sessionId', ${sessionId}, 'at', ${checkpoint}
            ) WHERE id = ${runId}`;
        }),
      ),
    rewindThread: (threadId, messageId) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              Effect.gen(function* () {
                const missionId = yield* threadOwner(threadId);

                if (missionId === null)
                  return yield* Effect.fail(new Error("Thread no longer exists"));

                yield* ensurePrimaryThread(missionId);

                const [busy] = yield* sql`SELECT 1 FROM thread_runs
                  WHERE thread_id = ${threadId} AND parent_run_id IS NULL
                    AND status IN ('preparing', 'running', 'awaiting-approval')`;

                if (busy)
                  return yield* Effect.fail(
                    new ThreadRewindError("Stop the agent before rewinding this chat."),
                  );

                const runs = yield* sql<{
                  id: string;
                  parentRunId: string | null;
                  checkpointSession: string | null;
                  checkpoint: string | null;
                }>`SELECT id, parent_run_id AS parentRunId,
                    json_extract(checkpoint, '$.sessionId') AS checkpointSession,
                    json_extract(checkpoint, '$.at') AS checkpoint
                  FROM thread_runs WHERE thread_id = ${threadId}`;

                const rows = yield* sql<{ event: string }>`SELECT event FROM thread_events
                  WHERE thread_id = ${threadId} ORDER BY sequence`;

                const events = withoutRewoundRuns(
                  rows.map((row) =>
                    Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(row.event),
                  ),
                );

                const byId = new Map(runs.map((run) => [run.id, run]));
                const roots = [
                  ...new Set(
                    events.flatMap((event) =>
                      byId.get(event.runId)?.parentRunId === null ? [event.runId] : [],
                    ),
                  ),
                ];

                const target = events.find(
                  (event) =>
                    event.type === "message-start" &&
                    event.messageId === messageId &&
                    roots.includes(event.runId),
                );

                if (target?.type !== "message-start")
                  return yield* Effect.fail(
                    new ThreadRewindError("This message is no longer part of the thread."),
                  );

                const cut = roots.indexOf(target.runId) + (target.role === "user" ? 0 : 1);
                const dropped = new Set(roots.slice(cut));

                if (dropped.size === 0)
                  return yield* Effect.fail(
                    new ThreadRewindError("Nothing follows this message to rewind."),
                  );

                const engaged = new Set(
                  events.flatMap((event) =>
                    event.type === "run-usage" && event.phase === "response" ? [event.runId] : [],
                  ),
                );

                let resume: { sessionId: string; at: string } | null = null;

                for (const runId of roots.slice(0, cut).reverse()) {
                  const run = byId.get(runId);

                  if (run?.checkpointSession && run.checkpoint) {
                    resume = { sessionId: run.checkpointSession, at: run.checkpoint };

                    break;
                  }

                  if (engaged.has(runId))
                    return yield* Effect.fail(
                      new ThreadRewindError(
                        "Chef saved no rewind point for this part of the thread, so it can't rewind here.",
                      ),
                    );
                }

                if (resume)
                  yield* sql`UPDATE threads SET resume_token = json_set(resume_token,
                      '$.value', ${resume.sessionId}, '$.resumeAt', ${resume.at})
                    WHERE id = ${threadId} AND resume_token IS NOT NULL`;
                else yield* sql`UPDATE threads SET resume_token = NULL WHERE id = ${threadId}`;

                yield* sql`DELETE FROM thread_agent_sessions WHERE thread_id = ${threadId}`;

                const [last] = yield* sql<{
                  sequence: number;
                }>`SELECT COALESCE(MAX(sequence), 0) AS sequence
                  FROM thread_events WHERE thread_id = ${threadId}`;

                const event = Schema.decodeUnknownSync(ThreadEvent)({
                  missionId,
                  runId: roots[cut],
                  type: "thread-rewound",
                  runIds: runs.flatMap((run) =>
                    dropped.has(run.id) || (run.parentRunId && dropped.has(run.parentRunId))
                      ? [run.id]
                      : [],
                  ),
                  sequence: (last?.sequence ?? 0) + 1,
                  createdAt: new Date().toISOString(),
                });

                if (event.type !== "thread-rewound")
                  return yield* Effect.die(new Error("Unexpected rewind event"));

                yield* sql`INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event)
                  VALUES (${missionId}, ${threadId}, ${event.runId}, ${event.sequence}, ${JSON.stringify(event)})`;

                return event;
              }),
            );
          }),
        )
        .then(
          Exit.match({
            onSuccess: (event) => event,
            onFailure: (cause) => Promise.reject(Cause.squash(cause)),
          }),
        ),
    interruptThreadRuns: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const runs = yield* sql<{
                id: string;
                missionId: string;
              }>`SELECT id, mission_id AS missionId FROM thread_runs
          WHERE status IN ('preparing', 'running', 'awaiting-approval')`;

              for (const run of runs)
                yield* insertThreadEvent({
                  missionId: run.missionId,
                  runId: run.id,
                  type: "run-status",
                  status: "interrupted",
                  message:
                    "The local service stopped during this run. Send a follow-up to resume the thread.",
                });
            }),
          );
        }),
      ),
    createConversation: (input, creatorRunId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const threadId = randomUUID();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              if ((yield* threadOwner(input.creatorThreadId)) !== input.missionId)
                return yield* Effect.fail(new Error("The creator's thread left the Mission"));

              yield* ensurePrimaryThread(input.missionId);
              const now = new Date().toISOString();
              const conversation = Schema.decodeUnknownSync(AgentConversation)({
                ...input,
                threadId,
                status: "ready",
                result: null,
                createdAt: now,
                startedAt: null,
              });

              yield* sql`INSERT INTO threads (id, mission_id, name, created_at, last_activity_at, last_read_at)
              VALUES (${threadId}, ${conversation.missionId}, ${conversation.title}, ${now}, ${now}, ${now})`;

              yield* sql`INSERT INTO agent_conversations (id, mission_id, thread_id, creator_thread_id,
                creator_json, assignee_json, above_json, title, brief, access, status, created_at)
              VALUES (${conversation.id}, ${conversation.missionId}, ${threadId}, ${conversation.creatorThreadId},
                ${JSON.stringify(conversation.creator)}, ${JSON.stringify(conversation.assignee)},
                ${JSON.stringify(conversation.above)}, ${conversation.title}, ${conversation.brief}, ${conversation.access},
                'ready', ${now})`;

              const event = yield* insertThreadEvent({
                missionId: conversation.missionId,
                runId: creatorRunId,
                type: "conversation-started",
                conversationId: conversation.id,
                conversationThreadId: threadId,
                title: conversation.title,
                assignee: conversation.assignee,
                access: conversation.access,
              });

              return { conversation, event };
            }),
          );
        }),
      ),
    conversation: (conversationId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return (yield* readConversations(sql`id = ${conversationId}`))[0] ?? null;
        }),
      ),
    threadConversation: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return (yield* readConversations(sql`thread_id = ${threadId}`))[0] ?? null;
        }),
      ),
    conversationsStartedIn: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* readConversations(sql`creator_thread_id = ${threadId}`);
        }),
      ),
    claimConversation: (missionId, edit, limit) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const active = (yield* sql<{ access: string }>`SELECT access FROM agent_conversations
                WHERE mission_id = ${missionId} AND status IN ('running', 'awaiting-approval')`).map(
                (row) => row.access,
              );

              if (active.length >= limit) return null;
              const editing = edit && !active.includes("edit");
              const [next] =
                yield* sql<ConversationRow>`SELECT ${sql.unsafe(conversationColumns)} FROM agent_conversations
                WHERE mission_id = ${missionId} AND status = 'ready'
                  AND (access = 'read' OR (${editing ? 1 : 0} = 1 AND id = (
                    SELECT id FROM agent_conversations WHERE mission_id = ${missionId}
                      AND access = 'edit' AND status = 'ready'
                    ORDER BY created_at, rowid LIMIT 1)))
                ORDER BY created_at, rowid LIMIT 1`;

              if (!next) return null;

              const startedAt = new Date().toISOString();
              const claimed = yield* sql`UPDATE agent_conversations
                SET status = 'running', started_at = ${startedAt}
                WHERE id = ${next.id} AND status = 'ready' RETURNING id`;

              return claimed.length > 0
                ? decodeConversation({ ...next, status: "running", startedAt })
                : null;
            }),
          );
        }),
      ),
    setConversationStatus: (conversationId, status) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          // SAFETY: a conversation sent back to ready hasn't started, so it loses its start time.
          yield* sql`UPDATE agent_conversations SET status = ${status},
              started_at = CASE WHEN ${status} = 'ready' THEN NULL ELSE started_at END
            WHERE id = ${conversationId} AND status IN ('running', 'awaiting-approval')`;
        }),
      ),
    finishConversation: (conversationId, status, result) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const finished = yield* sql`UPDATE agent_conversations
            SET status = ${status}, result = ${result}, delivered = 0
            WHERE id = ${conversationId} AND status IN ('running', 'awaiting-approval') RETURNING id`;

          return finished.length > 0;
        }),
      ),
    refreshConversationResult: (conversationId, result) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const refreshed = yield* sql`UPDATE agent_conversations
            SET status = 'done', result = ${result}, delivered = 0
            WHERE id = ${conversationId} AND status IN ('done', 'failed') RETURNING id`;

          return refreshed.length > 0;
        }),
      ),
    stopConversation: (missionId, conversationId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const stopped = yield* sql`UPDATE agent_conversations SET status = 'stopped'
            WHERE id = ${conversationId} AND mission_id = ${missionId} AND status = 'ready' RETURNING id`;

          return stopped.length > 0;
        }),
      ),
    restartConversation: (missionId, conversationId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const restarted = yield* sql`UPDATE agent_conversations
            SET status = 'ready', result = NULL, delivered = 0, started_at = NULL
            WHERE id = ${conversationId} AND mission_id = ${missionId}
              AND status IN ('stopped', 'failed')
            RETURNING id`;

          return restarted.length > 0;
        }),
      ),
    recoverConversations: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`UPDATE agent_conversations SET status = 'ready'
            WHERE status IN ('running', 'awaiting-approval')`;
        }),
      ),
    undeliveredConversations: ({ missionId, creatorThreadId } = {}) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* readConversations(
            sql.and([
              sql`status IN ('done', 'failed') AND delivered = 0`,
              ...(missionId === undefined ? [] : [sql`mission_id = ${missionId}`]),
              ...(creatorThreadId === undefined
                ? []
                : [sql`creator_thread_id = ${creatorThreadId}`]),
            ]),
          );
        }),
      ),
    readyMissions: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return (yield* sql<{ missionId: string }>`SELECT DISTINCT mission_id AS missionId
            FROM agent_conversations WHERE status = 'ready'`).map((row) => row.missionId);
        }),
      ),
    createTerminalSession: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const session = Schema.decodeUnknownSync(TerminalSession)(input);
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const missions = yield* sql`SELECT id FROM missions WHERE id = ${session.missionId}`;

              if (missions.length === 0)
                return yield* Effect.fail(new Error("Mission no longer exists"));

              yield* sql`INSERT INTO sessions (id, mission_id, repository_id, kind, execution_id, status, exit_code)
                VALUES (${session.id}, ${session.missionId}, ${session.repositoryId ?? null}, ${session.kind}, ${session.executionId},
                  ${session.status}, ${session.exitCode})`;
            }),
          );
        }),
      ),
    openDiffSession: (missionId, repositoryId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [workspace] = yield* sql<{ projectId: string }>`
                SELECT project_id AS projectId FROM mission_workspaces
                WHERE mission_id = ${missionId} AND repository_id = ${repositoryId}`;

              if (!workspace)
                return yield* Effect.fail(new Error("This Mission has no such workspace"));

              yield* sql`INSERT INTO diff_sessions (id, mission_id, project_id, repository_id)
                VALUES (${randomUUID()}, ${missionId}, ${workspace.projectId}, ${repositoryId})
                ON CONFLICT (mission_id, repository_id) DO NOTHING`;

              const [row] = yield* sql<{ id: string; path: string | null; staged: number }>`
                SELECT id, path, staged FROM diff_sessions
                WHERE mission_id = ${missionId} AND repository_id = ${repositoryId}`;

              return Schema.decodeUnknownSync(DiffSession)({
                id: row?.id,
                missionId,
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
                yield* sql`SELECT id, mission_id AS missionId, repository_id AS repositoryId, kind,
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

              yield* sql`UPDATE navigation SET project_id = ${projectId}, mission_id = NULL WHERE singleton = 1`;
            }),
          );
        }),
      ),
    selectMission: (missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const [mission] = yield* sql<{
                projectId: string | null;
              }>`SELECT project_id AS projectId FROM missions WHERE id = ${missionId}`;

              if (!mission) return yield* Effect.fail(new Error("Mission no longer exists"));
              yield* sql`UPDATE navigation SET project_id = ${mission.projectId}, mission_id = ${missionId} WHERE singleton = 1`;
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
    activityEvents: (projectId, since, botId = null) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const botRuns =
                botId === null
                  ? []
                  : yield* sql<{
                      runId: string;
                      missionId: string;
                      createdAt: string | null;
                    }>`SELECT c.run_id AS runId, c.mission_id AS missionId,
                json_extract(c.event, '$.createdAt') AS createdAt
              FROM thread_events c JOIN missions t ON t.id = c.mission_id
              WHERE json_extract(c.event, '$.type') = 'run-started'
                AND json_extract(c.event, '$.agent.botId') = ${botId}
                AND (${projectId} IS NULL OR t.project_id = ${projectId})`;

              const ownedStarts =
                botId === null
                  ? []
                  : yield* sql<{
                      missionId: string;
                      createdAt: string | null;
                    }>`SELECT c.mission_id AS missionId,
                json_extract(c.event, '$.createdAt') AS createdAt
              FROM thread_events c JOIN missions t ON t.id = c.mission_id
              WHERE t.owner_bot_id = ${botId} AND c.sequence = 1 AND c.thread_id = c.mission_id
                AND (${projectId} IS NULL OR t.project_id = ${projectId})`;

              const firstAnswers = new Map<string, string>();

              for (const { missionId, createdAt } of [...botRuns, ...ownedStarts]) {
                const first = firstAnswers.get(missionId);

                if (createdAt !== null && (first === undefined || createdAt < first))
                  firstAnswers.set(missionId, createdAt);
              }

              const starts =
                botId === null
                  ? yield* sql<{ createdAt: string }>`SELECT
                json_extract(c.event, '$.createdAt') AS createdAt
              FROM thread_events c JOIN missions t ON t.id = c.mission_id
              WHERE c.sequence = 1 AND c.thread_id = c.mission_id
                AND (${projectId} IS NULL OR t.project_id = ${projectId})
                AND json_extract(c.event, '$.createdAt') >= ${since}`
                  : [...firstAnswers.values()]
                      .filter((createdAt) => createdAt >= since)
                      .map((createdAt) => ({ createdAt }));

              const prompts = yield* sql<{ createdAt: string }>`SELECT
                json_extract(c.event, '$.createdAt') AS createdAt
              FROM thread_events c
                JOIN missions t ON t.id = c.mission_id
                JOIN thread_runs r ON r.id = c.run_id
              WHERE r.parent_run_id IS NULL
                AND (${projectId} IS NULL OR t.project_id = ${projectId})
                AND json_extract(c.event, '$.type') = 'message-start'
                AND json_extract(c.event, '$.role') = 'user'
                AND json_extract(c.event, '$.createdAt') >= ${since}
                AND (${botId} IS NULL
                  OR t.owner_bot_id = ${botId}
                  OR EXISTS (SELECT 1 FROM json_each(c.event, '$.context.recipients') recipient
                    WHERE json_extract(recipient.value, '$.type') = 'bot'
                      AND json_extract(recipient.value, '$.botId') = ${botId})
                  OR EXISTS (SELECT 1 FROM json_each(c.event, '$.context.mentions') mention
                    WHERE json_extract(mention.value, '$.target.type') = 'bot'
                      AND json_extract(mention.value, '$.target.botId') = ${botId}))`;

              const usage = yield* sql<{ event: string }>`SELECT c.event
              FROM thread_events c JOIN missions t ON t.id = c.mission_id
              WHERE (${projectId} IS NULL OR t.project_id = ${projectId})
                AND json_extract(c.event, '$.type') = 'run-usage'
                AND (${botId} IS NULL
                  OR c.run_id IN (SELECT value FROM json_each(${JSON.stringify(botRuns.map((run) => run.runId))}))
                  OR (t.owner_bot_id = ${botId}
                    AND c.run_id IN (SELECT id FROM thread_runs WHERE parent_run_id IS NULL)))
              ORDER BY c.mission_id, c.thread_id, c.sequence`;

              return {
                missionStarts: starts.map((row) => row.createdAt),
                prompts: prompts.map((row) => row.createdAt),
                cumulativeUsage: usage.flatMap((row) => {
                  const event = Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(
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
              const usage = yield* sql<{ event: string }>`SELECT event FROM thread_events
              WHERE json_extract(event, '$.type') = 'run-usage'
              ORDER BY mission_id, thread_id, sequence`;

              const standalone = yield* sql<{
                kind: string;
                createdAt: string;
                report: string;
              }>`SELECT
                kind, created_at AS createdAt, report FROM generation_usage ORDER BY created_at`;

              return {
                missionUsage: usage.flatMap((row) => {
                  const event = Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(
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
            (id, name, scopes, client_kind, platform, token_hash, created_at, last_seen_at, last_seen_ip, user_id)
            VALUES (${device.id}, ${device.name.trim()}, ${JSON.stringify(device.scopes)},
              ${device.clientKind}, ${device.platform}, ${tokenHash}, ${device.createdAt},
              ${device.lastSeenAt}, ${device.lastSeenIp}, ${device.userId})`;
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
    users: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`SELECT ${sql.unsafe(userColumns)} FROM users
            WHERE removed_at IS NULL ORDER BY created_at, id`;

          return decodeUsers(rows);
        }),
      ),
    hasUsers: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`SELECT id FROM users WHERE removed_at IS NULL LIMIT 1`;

          return rows.length > 0;
        }),
      ),
    userById: (userId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`SELECT ${sql.unsafe(userColumns)} FROM users
            WHERE id = ${userId} AND removed_at IS NULL`;

          return decodeUsers(rows)[0] ?? null;
        }),
      ),
    userCredentials: (email) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            passwordHash: string;
          }>`SELECT ${sql.unsafe(userColumns)}, password_hash AS passwordHash FROM users
            WHERE lower(email) = lower(${email.trim()}) AND removed_at IS NULL`;

          return row ? { user: decodeUsers([row])[0]!, passwordHash: row.passwordHash } : null;
        }),
      ),
    createUser: (input, passwordHash, admission) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const email = input.email.trim();
              const refused = (reason: Extract<UserCreation, { kind: "refused" }>["reason"]) =>
                ({ kind: "refused", reason }) as const;

              const [anyone] = yield* sql`SELECT id FROM users WHERE removed_at IS NULL LIMIT 1`;

              if (admission.kind === "setup" && anyone) return refused("setup-done");
              if (admission.kind !== "setup" && !anyone) return refused("invite-required");

              const [taken] = yield* sql`SELECT id FROM users
                WHERE lower(email) = lower(${email}) AND removed_at IS NULL`;

              if (taken) return refused("email-taken");

              const [invite] = yield* sql<{ id: string; role: string; secretHash: string }>`
                SELECT id, role, secret_hash AS secretHash FROM user_invites
                WHERE lower(email) = lower(${email})`;

              if (admission.kind === "invite" && invite?.secretHash !== admission.secretHash)
                return refused("invite-unknown");

              if (admission.kind === "open") {
                const [removed] = yield* sql`SELECT id FROM users
                  WHERE lower(email) = lower(${email}) AND removed_at IS NOT NULL LIMIT 1`;

                if (invite || removed) return refused("invite-required");
              }

              const role = Match.value(admission.kind).pipe(
                Match.when("setup", () => "admin"),
                Match.when("open", () => "member"),
                Match.orElse(() => invite?.role),
              );

              const user = Schema.decodeUnknownSync(User)({ ...input, email, role });

              if (invite) yield* sql`DELETE FROM user_invites WHERE id = ${invite.id}`;

              yield* sql`INSERT INTO users (id, email, name, password_hash, role, created_at)
                VALUES (${user.id}, ${user.email}, ${user.name.trim()}, ${passwordHash}, ${user.role},
                  ${user.createdAt})`;

              return { kind: "created", user } as const;
            }),
          );
        }),
      ),
    setUserRole: (userId, role, roleScopes) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [user] = yield* sql<{ role: string }>`SELECT role FROM users
                WHERE id = ${userId} AND removed_at IS NULL`;

              if (!user) return "unknown" as const;
              if (user.role === role) return "changed" as const;
              if (user.role === "admin" && !(yield* otherAdmin(userId)))
                return "last-admin" as const;

              yield* sql`UPDATE users SET role = ${role} WHERE id = ${userId}`;

              const devices = yield* sql<DeviceRow>`SELECT ${sql.unsafe(deviceColumns)} FROM devices
                WHERE user_id = ${userId} AND revoked_at IS NULL`;

              for (const device of devices.map(storedDevice)) {
                const scopes =
                  role === "admin"
                    ? roleScopes
                    : device.scopes.filter((scope) => roleScopes.includes(scope));

                yield* sql`UPDATE devices SET scopes = ${JSON.stringify(scopes)} WHERE id = ${device.id}`;
              }

              return "changed" as const;
            }),
          );
        }),
      ),
    removeUser: (userId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [user] = yield* sql<{ role: string }>`SELECT role FROM users
                WHERE id = ${userId} AND removed_at IS NULL`;

              if (!user) return "unknown" as const;
              if (user.role === "admin" && !(yield* otherAdmin(userId)))
                return "last-admin" as const;

              const now = new Date().toISOString();

              yield* sql`UPDATE users SET removed_at = ${now} WHERE id = ${userId}`;
              yield* sql`UPDATE devices SET revoked_at = ${now}
                WHERE user_id = ${userId} AND revoked_at IS NULL`;

              return "changed" as const;
            }),
          );
        }),
      ),
    userInvites: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`SELECT id, email, role, created_at AS createdAt FROM user_invites
            ORDER BY created_at, id`;

          return Schema.decodeUnknownSync(Schema.Array(UserInvite))(rows);
        }),
      ),
    createUserInvite: (input, secretHash) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const invite = Schema.decodeUnknownSync(UserInvite)({
            ...input,
            email: input.email.trim(),
          });

          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [taken] = yield* sql`SELECT id FROM users
                WHERE lower(email) = lower(${invite.email}) AND removed_at IS NULL`;

              if (taken) return "email-taken" as const;

              yield* sql`DELETE FROM user_invites WHERE lower(email) = lower(${invite.email})`;
              yield* sql`INSERT INTO user_invites (id, email, role, secret_hash, created_at)
                VALUES (${invite.id}, ${invite.email}, ${invite.role}, ${secretHash}, ${invite.createdAt})`;

              return "created" as const;
            }),
          );
        }),
      ),
    revokeUserInvite: (inviteId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`DELETE FROM user_invites WHERE id = ${inviteId} RETURNING id`;

          return rows.length > 0;
        }),
      ),
    missionCreators: (missionIds) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if (missionIds?.length === 0) return [];

          return missionIds === undefined
            ? yield* sql<{
                id: string;
                createdBy: string | null;
              }>`SELECT id, created_by AS createdBy FROM missions`
            : yield* sql<{ id: string; createdBy: string | null }>`
                SELECT id, created_by AS createdBy FROM missions WHERE id IN ${sql.in(missionIds)}`;
        }),
      ),
    sessionMission: (sessionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{ missionId: string }>`
            SELECT mission_id AS missionId FROM sessions WHERE id = ${sessionId}
            UNION ALL SELECT mission_id AS missionId FROM diff_sessions WHERE id = ${sessionId}
            LIMIT 1`;

          return row?.missionId ?? null;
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
                yield* sql`INSERT INTO bots (${sql.unsafe(insertedBotColumns)})
                SELECT ${botValues(sql, bot, sql.unsafe("COALESCE(MAX(position) + 1, 0)"))} FROM bots`;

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
                  image = ${bot.image}, avatar = ${bot.avatar}, harness_id = ${bot.harnessId},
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
              yield* sql`UPDATE missions SET owner_bot_id = NULL WHERE owner_bot_id = ${botId}`;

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
    seedBots: (starters) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [settings] = yield* sql<{
                seeded: number;
              }>`SELECT seeded FROM brigade_settings WHERE singleton = 1`;

              const [hired] = yield* sql`SELECT 1 FROM bots LIMIT 1`;
              const seed = settings?.seeded !== 1 && !hired;

              for (const [position, input] of seed ? starters.entries() : []) {
                const bot = Schema.decodeUnknownSync(Bot)({ ...input, position });

                yield* sql`INSERT INTO bots (${sql.unsafe(insertedBotColumns)})
                VALUES (${botValues(sql, bot, sql`${bot.position}`)})`;
              }

              yield* sql`INSERT INTO brigade_settings (singleton, seeded) VALUES (1, 1)
                ON CONFLICT(singleton) DO UPDATE SET seeded = 1`;

              return seed;
            }),
          );
        }),
      ),
    close: () => runtime.dispose(),
  };
}
