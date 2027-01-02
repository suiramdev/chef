import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

import {
  AiReview,
  ReadingGuide,
  AgentAccount,
  AgentAccountSettings,
  AgentChange,
  AgentCredential,
  CredentialHolder,
  ModelFallbacks,
  ProviderUsage,
  ApprovalRule,
  Bot,
  ThreadEvent,
  withoutRewoundRuns,
  defaultMissionName,
  DiffSession,
  Draft,
  type EndedRun,
  EndedRunStatus,
  type EffortLevel,
  ForgeHost,
  HeldMessage,
  Machine,
  PendingHandOff,
  MessageAttachment,
  type MessageMatch,
  AgentAvatarId,
  type Author,
  type MessageContext,
  type MessageReaction,
  messageContext,
  Project,
  ProjectId,
  RephraseSettings,
  SpeechSettings,
  ThreadSettings,
  RunUsage,
  defaultRephraseSettings,
  defaultSpeechSettings,
  defaultThreadSettings,
  Repository,
  RepositoryLocation,
  Session,
  TerminalEvent,
  TerminalSession,
  McpServerSettings,
  ConnectorLink,
  ConnectorListing,
  type MarketplaceKind,
  StoredMarketplaceInstall,
  Mission,
  Thread,
  MissionId,
  MissionReport,
  type MissionReportKind,
  PullRequestWakeUp,
  pullRequestWakeUpLimit,
  PullRequestWatch,
  type PullRequestWatchStatus,
  type AgentMessageStop,
  agentMessageLimits,
  MissionWorkspace,
  PluginPart,
  WorktreeSetup,
} from "@chef/domain";
import { Cause, Effect, Exit, ManagedRuntime, Option, Schema, Struct } from "effect";
import { SqlClient, SqlError, type Statement } from "effect/sql";

import {
  createMessageIndex,
  indexBacklog,
  indexThreadEvent,
  searchMessages,
} from "./message-search";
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
  "prompt-suggestion",
  "ai-review",
  "reading-guide",
]);

export type GenerationUsageKind = typeof GenerationUsageKind.Type;

export type GenerationUsage = {
  missionUsage: ReadonlyArray<RunUsageEvent>;
  standalone: ReadonlyArray<{ kind: GenerationUsageKind; createdAt: string; report: RunUsage }>;
};

export type RecentMessage = {
  messageId: string;
  role: "user" | "assistant";
  text: string;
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

export type MissionOwnerChange = {
  readonly missionId: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly author: Author;
  readonly note: string | null;
  readonly handOff: boolean;
  readonly settings?: Pick<Mission, "model" | "effort"> & { readonly effortAuto: boolean };
};

export type RecordedEvent = { readonly threadId: string; readonly event: ThreadEvent };

export type AttachmentOwner =
  | { readonly kind: "mission"; readonly missionId: string }
  | { readonly kind: "chat"; readonly threadId: string };

export type ThreadRunContext = Omit<MessageContext, "attachments"> & {
  attachmentIds: ReadonlyArray<string>;
};

export type StoredPullRequestWatch = {
  readonly missionId: string;
  readonly repositoryId: string;
  readonly status: PullRequestWatchStatus;
  readonly url: string | null;
  readonly state: string | null;
  readonly wakeUps: number;
  readonly startedAt: string;
};

export type PullRequestWatchUpdate = {
  readonly missionId: string;
  readonly repositoryId: string;
  readonly status: PullRequestWatchStatus;
  readonly message: string | null;
  readonly pullRequest: { readonly number: number; readonly url: string } | null;
  readonly state: string | null;
};

export type PullRequestEventsInput = {
  readonly missionId: string;
  readonly repositoryId: string;
  readonly url: string;
  readonly silent: ReadonlyArray<string>;
  readonly wake: {
    readonly keys: ReadonlyArray<string>;
    readonly prompt: string;
    readonly summary: string;
    readonly wakeUp: PullRequestWakeUp;
  } | null;
};

export type PullRequestEventsOutcome = "woken" | "recorded" | "paused";

export type PendingPullRequestWakeUp = {
  readonly id: string;
  readonly missionId: string;
  readonly prompt: string;
  readonly wakeUp: PullRequestWakeUp;
};

export class WakeUpDeliveredError extends Error {
  override readonly name = "WakeUpDeliveredError";

  constructor() {
    super("These pull request wake-ups were already delivered.");
  }
}

export type DraftContent = Pick<Draft, "title" | "body">;

export type AgentMessageKind = "message" | "answer" | "collaboration";

export type StoredAgentMessage = {
  readonly id: string;
  readonly kind: AgentMessageKind;
  readonly senderBotId: string;
  readonly senderName: string;
  readonly peer: string;
  readonly originThreadId: string;
  readonly targetThreadId: string;
  readonly exchangeId: string;
  readonly text: string;
  readonly ask: boolean;
  readonly status: "sent" | "asked" | "answered";
  readonly answers: string | null;
  readonly runId: string | null;
  readonly messageId: string | null;
};

export type AgentMessageInput = Pick<
  StoredAgentMessage,
  | "id"
  | "kind"
  | "senderBotId"
  | "senderName"
  | "peer"
  | "originThreadId"
  | "targetThreadId"
  | "text"
  | "ask"
  | "answers"
> & {
  readonly held: { readonly message: HeldMessage; readonly request: string };
};

export type AgentMessageOutcome = "sent" | "answered-already" | AgentMessageStop;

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
};

export type StoredRemoteListener = {
  readonly enabled: boolean;
  readonly host: string;
  readonly port: number;
  readonly publicUrl: string | null;
};

const savedAuthorColumns = [
  ["held_messages", "context_json"],
  ["held_messages", "request_json"],
  ["agent_messages", "context_json"],
  ["missions", "handoff_json"],
] as const;

const ProviderCredentialTypeSchema = Schema.Literals(["api_key", "oauth"]);

export type ProviderCredentialType = typeof ProviderCredentialTypeSchema.Type;

const ProviderSecretSchema = Schema.Struct({
  type: ProviderCredentialTypeSchema,
  sealed: Schema.String,
  sealedFor: Schema.Literals(["provider", "account"]),
});

const UsageJson = Schema.fromJsonString(ProviderUsage);
const decodeUsage = Schema.decodeUnknownSync(UsageJson);
const encodeUsage = Schema.encodeSync(UsageJson);
const FallbacksJson = Schema.fromJsonString(ModelFallbacks);
const decodeFallbacks = Schema.decodeUnknownSync(FallbacksJson);
const encodeFallbacks = Schema.encodeSync(FallbacksJson);

// SAFETY: `sealed` is the SecretStore envelope of the whole credential; only its type is stored in the clear, so listing never opens a secret.
export type StoredProviderAccount = {
  readonly id: string;
  readonly agentAccountId: string;
  readonly providerId: string;
  readonly name: string;
  readonly type: ProviderCredentialType;
  readonly paused: boolean;
  readonly signedOut: boolean;
  readonly hint: string | null;
  readonly plan: string | null;
  readonly usage: ProviderUsage | null;
  readonly limited: boolean;
  readonly limitedUntil: number | null;
};

export type StoredProviderSecret = {
  readonly type: ProviderCredentialType;
  readonly sealed: string;
  readonly sealedFor: "provider" | "account";
};

export type ProviderAccountState = Partial<
  Pick<StoredProviderAccount, "signedOut" | "hint" | "plan" | "usage" | "limited" | "limitedUntil">
>;

// SAFETY: `sealed` is the SecretStore envelope of the server's env or header values; only their names are in the clear, inside the settings.
export type StoredMcpServer = {
  readonly settings: McpServerSettings;
  readonly sealed: string | null;
  readonly connector: ConnectorLink | null;
};

// SAFETY: `sealed` is the SecretStore envelope of the whole OAuth state for the server at that URL.
export type StoredMcpOAuthCredential = {
  readonly serverName: string;
  readonly serverUrl: string;
  readonly sealed: string;
};

const StoredCredential = Schema.Struct({
  ...Struct.omit(AgentCredential.fields, ["holderIds"]),
  sharedId: AgentCredential.fields.id,
  holderId: CredentialHolder,
  sealed: Schema.String,
});

export type StoredCredential = typeof StoredCredential.Type;

// SAFETY: only explicit user toggles are stored; a discovered extension without a row is enabled.
export type PluginDataKind = "value" | "secret";

export type StoredPlugin = {
  readonly id: string;
  readonly source: string;
  readonly root: string;
  readonly enabled: boolean;
  readonly parts: ReadonlyArray<PluginPart> | null;
};

export class BotNameTakenError extends Error {
  readonly field = "name";

  constructor() {
    super("Another agent already uses this name. Pick a different name.");
  }
}

export class ThreadRewindError extends Error {}

export class ThreadForkError extends Error {}

export type ThreadFork = {
  readonly threadId: string;
  readonly messageId: string;
  readonly mission: Mission;
  readonly cwd: string | null;
};

export type ForkedAttachment = { readonly from: string; readonly to: string };

export class ReportDeliveredError extends Error {
  override readonly name = "ReportDeliveredError";

  constructor() {
    super("These mission reports were already delivered.");
  }
}

export class AttachmentUnavailableError extends Error {
  readonly field = "attachment";

  constructor() {
    super("An attachment expired or was already sent. Attach the file again.");
  }
}

const openingEvents = 3;

export type ForgeItemMissionLink = {
  readonly missionId: string;
  readonly startedAt: string;
  readonly hostname: string;
  readonly repository: string;
  readonly kind: "pull-request" | "issue";
  readonly number: number;
};

export interface StoredSpeechSettings {
  readonly settings: SpeechSettings;
  readonly sealedApiKey: string | null;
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
    heldMessages: ReadonlyArray<HeldMessage>;
    pullRequestWatches: ReadonlyArray<PullRequestWatch>;
  }>;
  setRephraseSettings(settings: RephraseSettings): Promise<void>;
  speechSettings(): Promise<StoredSpeechSettings>;
  setSpeechSettings(stored: StoredSpeechSettings): Promise<void>;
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
  setAgentAccountExplorationModel(agentAccountId: string, model: string | null): Promise<boolean>;
  setAgentAccountAutoEffortCeiling(
    agentAccountId: string,
    ceiling: EffortLevel | null,
  ): Promise<boolean>;
  setAgentAccountFallbacks(agentAccountId: string, fallbacks: ModelFallbacks): Promise<boolean>;
  providerAccounts(agentAccountId: string): Promise<ReadonlyArray<StoredProviderAccount>>;
  providerSecret(id: string): Promise<StoredProviderSecret | null>;
  saveProviderSecret(
    account: Pick<
      StoredProviderAccount,
      "id" | "agentAccountId" | "providerId" | "name" | "type"
    > & {
      sealed: string;
    },
  ): Promise<boolean>;
  updateProviderAccount(
    agentAccountId: string,
    id: string,
    change: Partial<Pick<StoredProviderAccount, "name" | "paused">>,
  ): Promise<boolean>;
  saveProviderAccountState(id: string, state: ProviderAccountState): Promise<void>;
  providerUsage(agentAccountId: string): Promise<ReadonlyMap<string, ProviderUsage>>;
  saveProviderUsage(
    agentAccountId: string,
    providerId: string,
    usage: ProviderUsage,
  ): Promise<void>;
  orderProviderAccounts(
    agentAccountId: string,
    providerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<boolean>;
  modelsInUse(): Promise<ReadonlyArray<string>>;
  replaceModels(replacements: ReadonlyMap<string, string | null>): Promise<void>;
  deleteProviderAccount(agentAccountId: string, id: string): Promise<void>;
  hasSealedSecrets(): Promise<boolean>;
  mcpServers(): Promise<ReadonlyArray<StoredMcpServer>>;
  mcpServer(name: string): Promise<StoredMcpServer | null>;
  createMcpServer(server: StoredMcpServer): Promise<boolean>;
  updateMcpServer(server: Omit<StoredMcpServer, "connector">): Promise<boolean>;
  followConnector(name: string, from: ConnectorLink, to: ConnectorLink): Promise<boolean>;
  setMcpServerEnabled(name: string, enabled: boolean): Promise<boolean>;
  removeMcpServer(name: string): Promise<boolean>;
  mcpOAuthCredentials(): Promise<ReadonlyArray<StoredMcpOAuthCredential>>;
  saveMcpOAuthCredential(credential: StoredMcpOAuthCredential): Promise<boolean>;
  deleteMcpOAuthCredential(serverName: string): Promise<void>;
  credentials(): Promise<ReadonlyArray<StoredCredential>>;
  saveCredentials(
    credentials: ReadonlyArray<StoredCredential>,
    supersedes: CredentialHolder | null,
  ): Promise<void>;
  deleteCredential(sharedId: string): Promise<boolean>;
  plugins(): Promise<ReadonlyArray<StoredPlugin>>;
  savePlugins(plugins: ReadonlyArray<StoredPlugin>): Promise<void>;
  pluginData(plugin: string, kind: PluginDataKind, key: string): Promise<string | undefined>;
  pluginDataKeys(plugin: string, kind: PluginDataKind): Promise<ReadonlyArray<string>>;
  savePluginData(plugin: string, kind: PluginDataKind, key: string, value: string): Promise<void>;
  deletePluginData(plugin: string, entry?: { kind: PluginDataKind; key: string }): Promise<void>;
  pluginsWithData(): Promise<ReadonlySet<string>>;
  skillStates(): Promise<ReadonlyMap<string, boolean>>;
  setSkillEnabled(directory: string, enabled: boolean): Promise<void>;
  pluginPackages(): Promise<ReadonlyArray<string>>;
  addPluginPackage(source: string, replacing: ReadonlyArray<string>): Promise<void>;
  removePluginPackage(source: string): Promise<void>;
  marketplaceInstalls(): Promise<ReadonlyArray<StoredMarketplaceInstall>>;
  saveMarketplaceInstall(install: StoredMarketplaceInstall): Promise<void>;
  deleteMarketplaceInstall(kind: MarketplaceKind, slug: string): Promise<void>;
  marketplaceReady(): Promise<boolean>;
  setMarketplaceReady(): Promise<void>;
  connectorCatalog(): Promise<{
    readonly automatic: boolean;
    readonly listing: ConnectorListing | null;
  }>;
  setConnectorUpdates(automatic: boolean): Promise<void>;
  saveConnectorListing(listing: ConnectorListing): Promise<boolean>;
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
  setRepositoryWorktreeSetup(
    projectId: string,
    repositoryId: string,
    setup: WorktreeSetup | null,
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
  createDraft(draft: DraftContent & { projectId: string }): Promise<string | null>;
  updateDraft(draftId: string, draft: DraftContent): Promise<boolean>;
  deleteDraft(draftId: string): Promise<boolean>;
  markDraftLaunched(draftId: string, missionId: string): Promise<boolean>;
  beginThreadRun(
    mission: Mission,
    runId: string,
    prompt: string,
    create: boolean,
    context: ThreadRunContext,
    author?: Author,
    releases?: string,
    handsOff?: boolean,
  ): Promise<ReadonlyArray<ThreadEvent>>;
  beginChatRun(
    threadId: string,
    runId: string,
    prompt: string,
    context: ThreadRunContext,
    author?: Author,
    releases?: string,
  ): Promise<ReadonlyArray<ThreadEvent>>;
  appendUserMessage(
    missionId: string | null,
    runId: string,
    prompt: string,
    context: ThreadRunContext,
    author?: Author,
    releases?: string,
  ): Promise<ReadonlyArray<ThreadEvent>>;
  holdMessage(message: HeldMessage, request: string): Promise<void>;
  heldRequests(threadId: string): Promise<ReadonlyArray<{ id: string; request: string }>>;
  heldThreads(): Promise<ReadonlyArray<string>>;
  releaseHeldMessage(id: string): Promise<boolean>;
  removeReaction(
    missionId: string | null,
    threadId: string,
    runId: string,
    reaction: MessageReaction,
  ): Promise<ThreadEvent>;
  sendAgentMessage(input: AgentMessageInput): Promise<AgentMessageOutcome>;
  agentMessage(id: string): Promise<StoredAgentMessage | null>;
  pendingAsks(threadId?: string): Promise<ReadonlyArray<StoredAgentMessage>>;
  resetAgentMessages(botId: string): Promise<void>;
  recordMissionReport(report: {
    readonly missionId: string;
    readonly source: string;
    readonly kind: MissionReportKind;
    readonly detail: string | null;
  }): Promise<ReadonlyArray<string>>;
  undeliveredReports(filter: {
    readonly wakes: boolean;
    readonly botId?: string;
  }): Promise<ReadonlyArray<MissionReport>>;
  exchangeStarter(threadId: string, exchangeId: string): Promise<Author["type"] | null>;
  setMissionWatchPullRequests(missionId: string, watch: boolean | null): Promise<boolean>;
  pullRequestWatch(missionId: string, repositoryId: string): Promise<StoredPullRequestWatch | null>;
  savePullRequestWatch(update: PullRequestWatchUpdate): Promise<boolean>;
  handledPullRequestEvents(
    missionId: string,
    url: string,
    keys: ReadonlyArray<string>,
  ): Promise<ReadonlySet<string>>;
  recordPullRequestEvents(input: PullRequestEventsInput): Promise<PullRequestEventsOutcome>;
  undeliveredWakeUps(missionId?: string): Promise<ReadonlyArray<PendingPullRequestWakeUp>>;
  resetPullRequestWakeUps(missionId: string): Promise<boolean>;
  stopPullRequestWatches(
    watched: ReadonlyArray<{ readonly missionId: string; readonly repositoryId: string }>,
  ): Promise<boolean>;
  threadMission(threadId: string): Promise<string | null>;
  thread(threadId: string): Promise<{ missionId: string | null; botId: string | null } | null>;
  agentChat(botId: string): Promise<string | null>;
  openAgentChat(botId: string): Promise<string | null>;
  changeMissionOwner(change: MissionOwnerChange): Promise<ReadonlyArray<RecordedEvent> | null>;
  pendingHandOff(missionId: string): Promise<PendingHandOff | null>;
  pendingHandOffs(): Promise<ReadonlyArray<string>>;
  failHandOff(missionId: string, message: string): Promise<RecordedEvent | null>;
  failCollaboration(heldId: string, message: string): Promise<RecordedEvent | null>;
  missionContinues(missionId: string): Promise<boolean>;
  agentChatPage(
    threadId: string,
    before?: number,
  ): Promise<{
    events: ReadonlyArray<ThreadEvent>;
    cursor: number;
    watermark: number;
    more: boolean;
  }>;
  missionThreads(missionId: string): Promise<ReadonlyArray<string>>;
  forgeItemMissions(): Promise<ReadonlyArray<ForgeItemMissionLink>>;
  stageAttachment(attachment: MessageAttachment, owner?: AttachmentOwner): Promise<void>;
  missionAttachment(missionId: string, attachmentId: string): Promise<MessageAttachment | null>;
  chatAttachment(threadId: string, attachmentId: string): Promise<MessageAttachment | null>;
  stagedAttachment(attachmentId: string): Promise<MessageAttachment | null>;
  discardUnsentAttachments(
    stagedBefore: Date,
    storedIds: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<string>>;
  appendThreadEvent(event: ThreadEventInput): Promise<ThreadEvent>;
  beginChildRun(
    missionId: string | null,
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
  recentMessages(threadId: string): Promise<ReadonlyArray<RecentMessage>>;
  searchMessages(
    query: string,
    missionsOnly?: boolean,
  ): Promise<{ messages: ReadonlyArray<MessageMatch>; indexing: boolean }>;
  indexStoredMessages(): Promise<boolean>;
  threadSession(
    threadId: string,
  ): Promise<{ sessionId: string; cwd: string | null; resumeAt: string | null } | null>;
  setThreadSession(threadId: string, sessionId: string, cwd: string): Promise<void>;
  setRunCheckpoint(runId: string, sessionId: string, checkpoint: string): Promise<void>;
  rewindThread(threadId: string, messageId: string): Promise<ThreadRewound>;
  forkThread(fork: ThreadFork): Promise<ReadonlyArray<ForkedAttachment>>;
  interruptThreadRuns(): Promise<void>;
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
  remoteListener(): Promise<StoredRemoteListener | null>;
  setRemoteListener(listener: StoredRemoteListener): Promise<void>;
  bots(): Promise<ReadonlyArray<Bot>>;
  bot(botId: string): Promise<Bot | null>;
  createBot(bot: Omit<Bot, "position">): Promise<Bot>;
  updateBot(botId: string, patch: BotPatch): Promise<Bot | null>;
  setBotArchived(botId: string, archived: boolean): Promise<boolean>;
  deleteBot(
    botId: string,
  ): Promise<{ chatThreadId: string | null; attachmentIds: ReadonlyArray<string> } | null>;
  reorderBots(botIds: ReadonlyArray<string>): Promise<boolean>;
  setDefaultBotId(botId: string | null): Promise<boolean>;
  seedBots(bots: ReadonlyArray<Omit<Bot, "position">>): Promise<boolean>;
  recordAgentChanges(input: AgentChangesInput): Promise<ReadonlyArray<ThreadEvent> | null>;
  agentChange(changeId: string): Promise<AgentChange | null>;
  undoneAgentChanges(botId: string): Promise<ReadonlyArray<AgentChange>>;
  undoAgentChange(
    changeId: string,
    instructions: InstructionsChange | null,
  ): Promise<RecordedEvent | null>;
  proposeRule(input: Omit<RuleProposal, "status">): Promise<ThreadEvent>;
  ruleProposal(proposalId: string): Promise<RuleProposal | null>;
  waitingRules(botId: string): Promise<ReadonlyArray<string>>;
  declinedRules(botId: string): Promise<ReadonlyArray<string>>;
  saveRuleProposal(
    proposalId: string,
    change: AgentChangesInput["changes"][number],
    instructions: InstructionsChange,
  ): Promise<RecordedEvent | null>;
  refuseRuleProposal(proposalId: string): Promise<RecordedEvent | null>;
  aiReviews(itemKey: string): Promise<ReadonlyArray<AiReview>>;
  aiReview(reviewId: string): Promise<AiReview | null>;
  runningAiReviews(): Promise<ReadonlyArray<AiReview>>;
  saveAiReview(itemKey: string, review: AiReview): Promise<void>;
  readingGuide(itemKey: string): Promise<ReadingGuide | null>;
  unfinishedReadingGuides(): Promise<ReadonlyArray<ReadingGuide>>;
  saveReadingGuide(itemKey: string, guide: ReadingGuide, unfinished: boolean): Promise<void>;
  close(): Promise<void>;
}

export type InstructionsChange = { readonly before: string; readonly after: string };

export type AgentChangesInput = {
  readonly runId: string;
  readonly changes: ReadonlyArray<Omit<AgentChange, "createdAt" | "undoneAt">>;
  readonly instructions: (InstructionsChange & { readonly botId: string }) | null;
};

export type RuleProposal = {
  readonly id: string;
  readonly botId: string;
  readonly missionId: string;
  readonly runId: string;
  readonly rule: string;
  readonly status: "waiting" | "saved" | "refused";
};

export const undoneAgentChangeLimit = 20;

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

const decodeMarketplaceInstall = Schema.decodeUnknownSync(
  Schema.fromJsonString(StoredMarketplaceInstall),
);

const decodePluginParts = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(PluginPart)));

const decodeStoredBot = Schema.decodeUnknownSync(StoredBot);
const isAgentAvatarId = Schema.is(AgentAvatarId);

const retiredAvatars: ReadonlyMap<string, AgentAvatarId> = new Map([
  ["egg", "chef"],
  ["rocket", "squid"],
  ["magnifier", "alien"],
  ["shield", "turtle"],
  ["palette", "imp"],
  ["book", "moth"],
  ["mug", "elephant"],
  ["ghost", "octopus"],
  ["cloud", "sheep"],
  ["star", "spider"],
  ["sprout", "snake"],
  ["lightbulb", "rabbit"],
  ["chat", "whale"],
  ["brain", "snail"],
  ["controller", "crab"],
  ["watering-can", "dino"],
  ["crown", "fox"],
  ["laptop", "pup"],
  ["hatching-egg", "chick"],
]);

const storedAvatar = (avatar: string | null): AgentAvatarId | null =>
  isAgentAvatarId(avatar) ? avatar : (retiredAvatars.get(avatar ?? "") ?? null);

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
    avatar: storedAvatar(row.avatar),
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
  connector: string | null;
};

const mcpServerColumns = `name, description, transport_json AS transport, secrets_sealed AS sealed,
  enabled, exposure, created_at AS createdAt, connector_json AS connector`;

const ConnectorLinkJson = Schema.fromJsonString(ConnectorLink);
const ConnectorListingJson = Schema.fromJsonString(ConnectorListing);

const decodeMcpServerSettings = Schema.decodeUnknownSync(
  Schema.Struct({
    ...McpServerSettings.fields,
    transport: Schema.fromJsonString(McpServerSettings.fields.transport),
  }),
);

const storedMcpServer = ({
  sealed,
  enabled,
  connector,
  ...row
}: McpServerRow): StoredMcpServer => ({
  settings: decodeMcpServerSettings({ ...row, enabled: enabled === 1 }),
  sealed,
  connector: connector === null ? null : Schema.decodeUnknownSync(ConnectorLinkJson)(connector),
});

const decodeStoredCredentials = Schema.decodeUnknownSync(Schema.Array(StoredCredential));

const StoredRepository = Schema.Struct({ ...Repository.fields, projectId: ProjectId });

const WorktreeSetupJson = Schema.fromJsonString(WorktreeSetup);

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

const StoredHeldMessage = Schema.Struct({
  ...HeldMessage.fields,
  context: Schema.fromJsonString(HeldMessage.fields.context),
});

const agentMessageColumns = `id, kind, sender_bot_id AS senderBotId, sender_name AS senderName, peer,
  origin_thread_id AS originThreadId, target_thread_id AS targetThreadId, exchange_id AS exchangeId,
  text, ask, status, answers, run_id AS runId, message_id AS messageId`;

type AgentMessageRow = Omit<StoredAgentMessage, "ask"> & { ask: number };

const storedAgentMessage = ({ ask, ...row }: AgentMessageRow): StoredAgentMessage => ({
  ...row,
  ask: ask === 1,
});

const reportColumns = `mission_reports.id, mission_reports.mission_id AS missionId,
  missions.name AS missionName, mission_reports.bot_id AS botId, mission_reports.kind,
  mission_reports.detail, mission_reports.created_at AS createdAt`;

type AgentChangeRow = {
  id: string;
  botId: string;
  kind: string;
  created: number;
  target: string | null;
  summary: string;
  before: string | null;
  after: string | null;
  createdAt: string;
  undoneAt: string | null;
};

const agentChangeColumns = `id, bot_id AS botId, kind, created, target, summary, before, after,
  created_at AS createdAt, undone_at AS undoneAt`;

const decodeAgentChange = Schema.decodeUnknownSync(AgentChange);

const agentChangeOf = (row: AgentChangeRow): AgentChange =>
  decodeAgentChange({ ...row, created: row.created === 1 });

export class AgentChangeConflict extends Error {
  override readonly name = "AgentChangeConflict";

  constructor() {
    super("The instructions changed since this rule was saved.");
  }
}

const connectorsBeforeLinks: ReadonlyArray<ConnectorLink> = [
  {
    slug: "notion",
    url: "https://mcp.notion.com/mcp",
    signIn: true,
    description: "Read and write docs, specs and notes",
  },
  {
    slug: "linear",
    url: "https://mcp.linear.app/mcp",
    signIn: true,
    description: "Read and update issues and projects",
  },
  {
    slug: "atlassian",
    url: "https://mcp.atlassian.com/v2/mcp",
    signIn: true,
    description: "Work with Jira issues and Confluence pages",
  },
  {
    slug: "figma",
    url: "http://127.0.0.1:3845/mcp",
    signIn: false,
    description: "Read designs while building interfaces",
  },
  {
    slug: "sentry",
    url: "https://mcp.sentry.dev/mcp",
    signIn: true,
    description: "Look up errors and stack traces",
  },
  {
    slug: "vercel",
    url: "https://mcp.vercel.com",
    signIn: true,
    description: "Check deployments and build logs",
  },
  {
    slug: "supabase",
    url: "https://mcp.supabase.com/mcp",
    signIn: true,
    description: "Query databases, schemas and logs",
  },
  {
    slug: "context7",
    url: "https://mcp.context7.com/mcp",
    signIn: false,
    description: "Look up current library docs",
  },
];

const retiredStarterInstructions: ReadonlyArray<readonly [string, string]> = [
  [
    "Work for another agent goes out as a conversation you start with start_conversation; work that can ship as its own pull request goes to create_mission. Give each agent a self-contained brief with the goal, the relevant files and what done looks like, then end your turn: each conversation's result comes back to you when it ends.",
    "Plan the work with update_tasks. Work for another agent goes out as a Mission it owns: start it with create_mission, naming that agent as its owner, with a self-contained first message holding the goal, the relevant files and what done looks like. Start one Mission per independent piece of work, then end your turn: each Mission you start reports back to your chat when it ends.",
  ],
  [
    "send finished changes to Reviewer before you report them done.",
    "before you report a change done, ask Reviewer to review its Mission with message_agent and ask, naming the Mission, then pass Reviewer's findings to the Mission's owner with message_mission.",
  ],
  [
    "When the work is done, tell them what changed, who did it and what was verified, and pass on anything that is still open.",
    "When the work is done, tell them in your chat what changed, which Missions and agents did it and what was verified, and pass on anything that is still open.",
  ],
  [
    "Read the surrounding code before changing it. Keep changes small and focused, match the existing style and conventions, and verify your work with the project's own checks before reporting back. Say what you changed and what you could not verify.",
    "Read the surrounding code before changing it. Keep changes small and focused, match the existing style and conventions, and verify your work with the project's own checks before reporting back. Say what you changed and what you could not verify. You usually own the Missions Lead starts for you: do the work in the Mission's workspaces, and end your turn with that report, which reaches Lead when the Mission ends. Review findings posted in your Mission's conversation are a colleague's: fix them, or say why not.",
  ],
  [
    "Review the changes you are asked about; read whole files, not only the diff. Report concrete findings with the file and line, the failure scenario and a suggested fix, most severe first. Do not edit files: describe the fix instead. When nothing is wrong, say so plainly.",
    "Review the changes you are asked about, usually a Mission another agent owns: read its branch in the Project's repository, whole files and not only the diff. Report concrete findings with the file and line, the failure scenario and a suggested fix, most severe first, as your answer to whoever asked. Do not edit files and never take over the Mission: describe the fix instead. When nothing is wrong, say so plainly.",
  ],
];

// SAFETY: the highest user_version this build's migrations write; bump it with every new versioned step.
export const schemaVersion = 32;

export const agentChatPageRuns = 20;

const agentChatPageLeastRuns = 5;

const agentChatPageEvents = 1500;

const threadReplayEvents = 512;

const recentMessageRuns = 4;

const isEndedRunStatus = Schema.is(EndedRunStatus);

const endedRunOf = (event: ThreadEvent): EndedRun | null =>
  event.type === "run-status" && isEndedRunStatus(event.status)
    ? { status: event.status, endedAt: event.createdAt }
    : null;

const lastEndedRun = (
  events: ReadonlyArray<ThreadEvent>,
  runIds: ReadonlySet<string>,
): EndedRun | null =>
  events.flatMap((event) => (runIds.has(event.runId) ? (endedRunOf(event) ?? []) : [])).at(-1) ??
  null;

export class NewerDatabaseError extends Error {
  override readonly name = "NewerDatabaseError";

  constructor(readonly version: number) {
    super(
      `Chef's data was saved by a newer version of Chef (database version ${version}, this one supports up to ${schemaVersion}). Update Chef to open it.`,
    );
  }
}

const nextMissionNumber = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [given] = yield* sql<{ last: number }>`UPDATE mission_numbers SET last = last + 1
    RETURNING last`;

  return given!.last;
});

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

const decodeReadingGuide = Schema.decodeUnknownSync(Schema.fromJsonString(ReadingGuide));

const decodeAiReview = Schema.decodeUnknownSync(Schema.fromJsonString(AiReview));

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

              if (!repositoryColumns.some((column) => column.name === "worktree_setup"))
                yield* sql`ALTER TABLE repositories ADD COLUMN worktree_setup TEXT`;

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

              yield* sql`CREATE TABLE IF NOT EXISTS speech_settings (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          settings TEXT NOT NULL,
          api_key_sealed TEXT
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

              yield* sql`CREATE TABLE IF NOT EXISTS skill_states (
          directory TEXT PRIMARY KEY,
          enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
          updated_at TEXT NOT NULL
        )`;

              yield* sql`CREATE TABLE IF NOT EXISTS pi_packages (
          source TEXT PRIMARY KEY,
          installed_at TEXT NOT NULL
        )`;

              yield* sql`CREATE TABLE IF NOT EXISTS plugins (
          id TEXT PRIMARY KEY,
          source TEXT NOT NULL,
          root TEXT NOT NULL,
          enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
          position INTEGER NOT NULL
        )`;

              const pluginColumns = yield* sql<{ name: string }>`PRAGMA table_info(plugins)`;

              if (!pluginColumns.some((column) => column.name === "parts_json"))
                yield* sql`ALTER TABLE plugins ADD COLUMN parts_json TEXT`;

              yield* sql`CREATE TABLE IF NOT EXISTS plugin_data (
          plugin_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('value', 'secret')),
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          PRIMARY KEY (plugin_id, kind, key)
        )`;

              yield* sql`CREATE TABLE IF NOT EXISTS marketplace_installs (
          kind TEXT NOT NULL CHECK (kind IN ('agent', 'skill', 'pack')),
          slug TEXT NOT NULL,
          install_json TEXT NOT NULL,
          PRIMARY KEY (kind, slug)
        )`;

              yield* sql`CREATE TABLE IF NOT EXISTS marketplace_ready (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1)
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

            if ((named?.user_version ?? 0) < 22) {
              for (const table of [
                "threads",
                "thread_runs",
                "thread_events",
                "thread_agent_sessions",
              ] as const) {
                const [existing] = yield* sql<{
                  sql: string;
                }>`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ${table}`;

                const relaxed = existing?.sql.replace(
                  /("?)mission_id\1 TEXT NOT NULL/,
                  "$1mission_id$1 TEXT",
                );

                if (!existing || relaxed === undefined || relaxed === existing.sql) continue;

                const indexes = yield* sql<{
                  sql: string;
                }>`SELECT sql FROM sqlite_master
                  WHERE type = 'index' AND tbl_name = ${table} AND sql IS NOT NULL`;

                yield* sql.unsafe(
                  relaxed.replace(
                    new RegExp(`^CREATE TABLE (IF NOT EXISTS )?("?)${table}\\2`),
                    `CREATE TABLE ${table}_migrate`,
                  ),
                );

                yield* sql.unsafe(`INSERT INTO ${table}_migrate SELECT * FROM "${table}"`);
                yield* sql.unsafe(`DROP TABLE "${table}"`);
                yield* sql.unsafe(`ALTER TABLE ${table}_migrate RENAME TO ${table}`);

                for (const index of indexes) yield* sql.unsafe(index.sql);
              }

              yield* sql`PRAGMA user_version = 22`;
            }

            if ((named?.user_version ?? 0) < 23) {
              const originColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(missions)`).map((column) => column.name);

              if (!originColumns.includes("started_from_mission_id"))
                yield* sql`ALTER TABLE missions ADD COLUMN started_from_mission_id TEXT`;

              if (!originColumns.includes("started_from_bot_id"))
                yield* sql`ALTER TABLE missions ADD COLUMN started_from_bot_id TEXT`;

              if (originColumns.includes("parent_mission_id"))
                yield* sql`UPDATE missions SET started_from_mission_id = parent_mission_id
                  WHERE started_from_mission_id IS NULL AND started_from_bot_id IS NULL`;

              yield* sql`PRAGMA user_version = 23`;
            }

            if ((named?.user_version ?? 0) < 24) {
              const handOffColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(missions)`).map((column) => column.name);

              if (!handOffColumns.includes("handoff_json"))
                yield* sql`ALTER TABLE missions ADD COLUMN handoff_json TEXT`;

              yield* sql`PRAGMA user_version = 24`;
            }

            if ((named?.user_version ?? 0) < 25) {
              yield* sql`CREATE TABLE IF NOT EXISTS agent_messages (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL CHECK (kind IN ('message', 'answer', 'collaboration')),
                sender_bot_id TEXT NOT NULL,
                sender_name TEXT NOT NULL,
                peer TEXT NOT NULL,
                origin_thread_id TEXT NOT NULL,
                target_thread_id TEXT NOT NULL,
                exchange_id TEXT NOT NULL,
                text TEXT NOT NULL,
                ask INTEGER NOT NULL CHECK (ask IN (0, 1)),
                status TEXT NOT NULL CHECK (status IN ('sent', 'asked', 'answered')),
                answers TEXT,
                run_id TEXT,
                message_id TEXT,
                created_at TEXT NOT NULL
              )`;

              yield* sql`CREATE INDEX IF NOT EXISTS agent_messages_exchange
                ON agent_messages (exchange_id)`;

              yield* sql`CREATE INDEX IF NOT EXISTS agent_messages_pair
                ON agent_messages (sender_bot_id, peer, created_at)`;

              yield* sql`CREATE INDEX IF NOT EXISTS agent_messages_message
                ON agent_messages (message_id)`;

              yield* sql`CREATE INDEX IF NOT EXISTS agent_messages_asked
                ON agent_messages (target_thread_id) WHERE status = 'asked'`;

              yield* sql`CREATE TABLE IF NOT EXISTS agent_message_resets (
                bot_id TEXT PRIMARY KEY,
                reset_at TEXT NOT NULL
              )`;

              yield* sql`PRAGMA user_version = 25`;
            }

            if ((named?.user_version ?? 0) < 26) {
              yield* sql`CREATE TABLE IF NOT EXISTS agent_changes (
                id TEXT PRIMARY KEY,
                bot_id TEXT NOT NULL,
                thread_id TEXT NOT NULL,
                run_id TEXT NOT NULL,
                kind TEXT NOT NULL CHECK (kind IN ('rule', 'memory', 'skill')),
                created INTEGER NOT NULL CHECK (created IN (0, 1)),
                target TEXT,
                summary TEXT NOT NULL,
                before TEXT,
                after TEXT,
                created_at TEXT NOT NULL,
                undone_at TEXT
              )`;

              yield* sql`CREATE INDEX IF NOT EXISTS agent_changes_bot
                ON agent_changes (bot_id, undone_at)`;

              yield* sql`PRAGMA user_version = 26`;
            }

            if ((named?.user_version ?? 0) < 27) {
              const watchColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(missions)`).map((column) => column.name);

              if (!watchColumns.includes("watch_pull_requests"))
                yield* sql`ALTER TABLE missions ADD COLUMN watch_pull_requests INTEGER
                  CHECK (watch_pull_requests IN (0, 1))`;

              yield* sql`CREATE TABLE IF NOT EXISTS pull_request_watches (
                mission_id TEXT NOT NULL,
                repository_id TEXT NOT NULL,
                status TEXT NOT NULL CHECK (status IN
                  ('waiting', 'watching', 'paused', 'ended', 'unavailable', 'unsupported')),
                message TEXT,
                number INTEGER,
                url TEXT,
                state_json TEXT,
                wake_ups INTEGER NOT NULL DEFAULT 0,
                started_at TEXT NOT NULL,
                checked_at TEXT NOT NULL,
                PRIMARY KEY (mission_id, repository_id)
              )`;

              yield* sql`CREATE TABLE IF NOT EXISTS pull_request_events (
                mission_id TEXT NOT NULL,
                url TEXT NOT NULL,
                event_key TEXT NOT NULL,
                wake_up_id TEXT,
                created_at TEXT NOT NULL,
                PRIMARY KEY (mission_id, url, event_key)
              )`;

              yield* sql`CREATE TABLE IF NOT EXISTS pull_request_wake_ups (
                id TEXT PRIMARY KEY,
                mission_id TEXT NOT NULL,
                repository_id TEXT NOT NULL,
                url TEXT NOT NULL,
                prompt TEXT NOT NULL,
                summary TEXT NOT NULL,
                wake_up_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                delivered_at TEXT
              )`;

              yield* sql`CREATE INDEX IF NOT EXISTS pull_request_wake_ups_undelivered
                ON pull_request_wake_ups (mission_id) WHERE delivered_at IS NULL`;

              yield* sql`PRAGMA user_version = 27`;
            }

            if ((named?.user_version ?? 0) < 28) {
              const tables = new Set(
                (yield* sql<{
                  name: string;
                }>`SELECT name FROM sqlite_master WHERE type = 'table'`).map((table) => table.name),
              );

              yield* sql`CREATE TEMP TABLE retired_threads (id TEXT PRIMARY KEY)`;
              yield* sql`INSERT OR IGNORE INTO retired_threads
                SELECT id FROM threads WHERE mission_id IS NOT NULL AND id <> mission_id`;

              for (const table of ["agent_conversations", "mission_tasks"] as const)
                if (tables.has(table))
                  yield* sql.unsafe(`INSERT OR IGNORE INTO retired_threads
                    SELECT thread_id FROM ${table} WHERE thread_id <> mission_id`);

              yield* sql`CREATE TEMP TABLE retired_runs (id TEXT PRIMARY KEY)`;
              yield* sql`INSERT OR IGNORE INTO retired_runs SELECT id FROM thread_runs
                WHERE thread_id IN (SELECT id FROM retired_threads)`;

              yield* sql`INSERT OR IGNORE INTO retired_runs SELECT id FROM thread_runs
                WHERE parent_run_id IN (SELECT id FROM retired_runs)`;

              const attachmentColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(attachments)`).map((column) => column.name);

              yield* sql`DELETE FROM attachments WHERE id IN (
                  SELECT json_extract(attachment.value, '$.id')
                  FROM thread_events, json_each(thread_events.event, '$.context.attachments') AS attachment
                  WHERE thread_events.thread_id IN (SELECT id FROM retired_threads)
                    AND json_extract(thread_events.event, '$.type') = 'message-start')
                AND id NOT IN (
                  SELECT json_extract(attachment.value, '$.id')
                  FROM thread_events, json_each(thread_events.event, '$.context.attachments') AS attachment
                  WHERE thread_events.thread_id NOT IN (SELECT id FROM retired_threads)
                    AND json_extract(thread_events.event, '$.type') = 'message-start')`;

              if (attachmentColumns.includes("thread_id"))
                yield* sql`DELETE FROM attachments
                  WHERE thread_id IN (SELECT id FROM retired_threads)`;

              yield* sql`DELETE FROM thread_events WHERE thread_id IN (SELECT id FROM retired_threads)
                OR run_id IN (SELECT id FROM retired_runs)`;

              yield* sql`DELETE FROM thread_events
                WHERE json_extract(event, '$.type') IN ('conversation-started', 'task-created')`;

              yield* sql`DELETE FROM thread_runs WHERE id IN (SELECT id FROM retired_runs)`;

              for (const table of ["thread_agent_sessions", "held_messages"] as const)
                if (tables.has(table))
                  yield* sql.unsafe(
                    `DELETE FROM ${table} WHERE thread_id IN (SELECT id FROM retired_threads)`,
                  );

              yield* sql`DELETE FROM agent_messages
                WHERE origin_thread_id IN (SELECT id FROM retired_threads)
                  OR target_thread_id IN (SELECT id FROM retired_threads)`;

              yield* sql`DELETE FROM threads WHERE id IN (SELECT id FROM retired_threads)`;
              yield* sql`DROP INDEX IF EXISTS agent_conversations_one_editor`;
              yield* sql`DROP INDEX IF EXISTS mission_tasks_one_editor`;
              yield* sql`DROP TABLE IF EXISTS agent_conversations`;
              yield* sql`DROP TABLE IF EXISTS mission_tasks`;
              yield* sql`DROP TABLE retired_runs`;
              yield* sql`DROP TABLE retired_threads`;

              for (const [before, after] of retiredStarterInstructions)
                yield* sql`UPDATE bots SET instructions = replace(instructions, ${before}, ${after})
                  WHERE instr(instructions, ${after}) = 0`;

              yield* sql`PRAGMA user_version = 28`;
            }

            if ((named?.user_version ?? 0) < 29) {
              const credentialColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(pi_credentials)`).map((column) => column.name);

              if (!credentialColumns.includes("id")) {
                yield* sql`CREATE TABLE provider_accounts_next (
                  id TEXT PRIMARY KEY,
                  agent_account_id TEXT NOT NULL REFERENCES agent_accounts(id) ON DELETE CASCADE,
                  provider_id TEXT NOT NULL,
                  name TEXT NOT NULL,
                  position INTEGER NOT NULL,
                  type TEXT NOT NULL CHECK (type IN ('api_key', 'oauth')),
                  sealed TEXT NOT NULL,
                  sealed_for TEXT NOT NULL DEFAULT 'account' CHECK (sealed_for IN ('provider', 'account')),
                  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
                  signed_out INTEGER NOT NULL DEFAULT 0 CHECK (signed_out IN (0, 1)),
                  hint TEXT,
                  plan TEXT,
                  usage TEXT,
                  limited INTEGER NOT NULL DEFAULT 0 CHECK (limited IN (0, 1)),
                  limited_until INTEGER,
                  updated_at TEXT NOT NULL
                )`;

                const credentials = yield* sql<{
                  agentAccountId: string;
                  providerId: string;
                }>`SELECT agent_account_id AS agentAccountId, provider_id AS providerId
                  FROM pi_credentials`;

                for (const { agentAccountId, providerId } of credentials)
                  yield* sql`INSERT INTO provider_accounts_next
                    (id, agent_account_id, provider_id, name, position, type, sealed, sealed_for, updated_at)
                    SELECT ${randomUUID()}, agent_account_id, provider_id, 'Account 1', 0, type, sealed,
                      'provider', updated_at
                    FROM pi_credentials
                    WHERE agent_account_id = ${agentAccountId} AND provider_id = ${providerId}`;

                yield* sql`DROP TABLE pi_credentials`;
                yield* sql`ALTER TABLE provider_accounts_next RENAME TO pi_credentials`;
                yield* sql`CREATE INDEX pi_credentials_order
                  ON pi_credentials(agent_account_id, provider_id, position)`;
              }

              const settingsColumnsNow = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(agent_account_settings)`).map((column) => column.name);

              if (!settingsColumnsNow.includes("fallbacks"))
                yield* sql`ALTER TABLE agent_account_settings ADD COLUMN fallbacks TEXT`;

              yield* sql`PRAGMA user_version = 29`;
            }

            if ((named?.user_version ?? 0) < 30) {
              const serverColumns = (yield* sql<{
                name: string;
              }>`PRAGMA table_info(mcp_servers)`).map((column) => column.name);

              if (!serverColumns.includes("connector_json"))
                yield* sql`ALTER TABLE mcp_servers ADD COLUMN connector_json TEXT`;

              for (const link of connectorsBeforeLinks)
                yield* sql`UPDATE mcp_servers
                  SET connector_json = ${Schema.encodeSync(ConnectorLinkJson)(link)}
                  WHERE name = ${link.slug} AND connector_json IS NULL
                    AND json_extract(transport_json, '$.type') = 'http'
                    AND json_extract(transport_json, '$.url') = ${link.url}
                    AND json_array_length(transport_json, '$.headers') = 0`;

              yield* sql`CREATE TABLE IF NOT EXISTS connector_catalog (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                automatic INTEGER NOT NULL DEFAULT 1 CHECK (automatic IN (0, 1)),
                listing_json TEXT
              )`;

              yield* sql`INSERT OR IGNORE INTO connector_catalog (singleton) VALUES (1)`;
              yield* sql`PRAGMA user_version = 30`;
            }

            if ((named?.user_version ?? 0) < 31) {
              yield* sql`CREATE TABLE IF NOT EXISTS rule_proposals (
                id TEXT PRIMARY KEY,
                bot_id TEXT NOT NULL,
                mission_id TEXT NOT NULL,
                run_id TEXT NOT NULL UNIQUE,
                rule TEXT NOT NULL,
                status TEXT NOT NULL CHECK (status IN ('waiting', 'saved', 'refused')),
                change_id TEXT,
                created_at TEXT NOT NULL,
                answered_at TEXT
              )`;

              yield* sql`CREATE INDEX IF NOT EXISTS rule_proposals_bot
                ON rule_proposals (bot_id, status)`;

              yield* sql`PRAGMA user_version = 31`;
            }

            if ((named?.user_version ?? 0) < 32) {
              yield* sql`UPDATE agent_accounts SET name = 'Chef'
                WHERE harness_id = 'pi' AND name = 'Pi'`;

              yield* sql`UPDATE agent_accounts SET harness_id = 'chef' WHERE harness_id = 'pi'`;
              yield* sql`UPDATE missions SET harness_id = 'chef' WHERE harness_id = 'pi'`;
              yield* sql`UPDATE bots SET harness_id = 'chef' WHERE harness_id = 'pi'`;
              yield* sql`UPDATE threads SET resume_token = NULL WHERE resume_token IS NOT NULL`;
              yield* sql`UPDATE thread_events SET event = replace(event, '"type":"pi"', '"type":"assistant"')
                WHERE instr(event, '"type":"pi"') > 0`;

              const [credentials] =
                yield* sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_credentials'`;

              if (credentials)
                yield* sql`UPDATE agent_credentials SET holder = 'assistant' WHERE holder = 'pi'`;

              for (const [table, column] of savedAuthorColumns) {
                const columns = (yield* sql.unsafe<{ name: string }>(
                  `PRAGMA table_info(${table})`,
                )).map(({ name }) => name);

                if (columns.includes(column))
                  yield* sql.unsafe(
                    `UPDATE ${table} SET ${column} = replace(${column}, '"type":"pi"', '"type":"assistant"')
                      WHERE instr(${column}, '"type":"pi"') > 0`,
                  );
              }

              const [agentSessions] =
                yield* sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'thread_agent_sessions'`;

              if (agentSessions) yield* sql`DELETE FROM thread_agent_sessions`;

              yield* sql`DROP TABLE IF EXISTS pi_extensions`;
              yield* sql`DROP TABLE IF EXISTS plugin_packages`;
              yield* sql`ALTER TABLE pi_packages RENAME TO plugin_packages`;
              yield* sql`DROP INDEX IF EXISTS pi_credentials_order`;
              yield* sql`ALTER TABLE pi_credentials RENAME TO provider_accounts`;
              yield* sql`CREATE INDEX provider_accounts_order
                ON provider_accounts(agent_account_id, provider_id, position)`;

              yield* sql`PRAGMA user_version = 32`;
            }

            const accountSettingsColumns = yield* sql<{
              name: string;
            }>`PRAGMA table_info(agent_account_settings)`;

            if (!accountSettingsColumns.some((column) => column.name === "exploration_model"))
              yield* sql`ALTER TABLE agent_account_settings ADD COLUMN exploration_model TEXT`;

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

            if (!missionColumns.includes("number"))
              yield* sql`ALTER TABLE missions ADD COLUMN number INTEGER`;

            // SAFETY: a run's checkpoint is where its engine session stood when it ended, so rewinding the thread can resume the session there. Idempotent and after every versioned step, so no earlier step drops it again and it never competes for a version number with another branch.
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

            if (!threadNameColumns.includes("bot_id"))
              yield* sql`ALTER TABLE threads ADD COLUMN bot_id TEXT`;

            if (!threadNameColumns.includes("ended_run_status")) {
              yield* sql`ALTER TABLE threads ADD COLUMN ended_run_status TEXT`;
              yield* sql`ALTER TABLE threads ADD COLUMN ended_run_at TEXT`;
              yield* sql`UPDATE threads SET ended_run_status = ended.status, ended_run_at = ended.at
                FROM (
                  SELECT e.thread_id AS threadId, json_extract(e.event, '$.status') AS status,
                    json_extract(e.event, '$.createdAt') AS at,
                    ROW_NUMBER() OVER (PARTITION BY e.thread_id ORDER BY e.sequence DESC) AS position
                  FROM thread_events e JOIN thread_runs r ON r.id = e.run_id
                  WHERE json_extract(e.event, '$.type') = 'run-status'
                    AND json_extract(e.event, '$.status') IN ${sql.in(EndedRunStatus.literals)}
                    AND r.parent_run_id IS NULL
                    AND e.run_id NOT IN (
                      SELECT dropped.value FROM thread_events rewind,
                        json_each(rewind.event, '$.runIds') AS dropped
                      WHERE json_extract(rewind.event, '$.type') = 'thread-rewound')
                ) AS ended
                WHERE ended.threadId = threads.id AND ended.position = 1`;
            }

            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS missions_number ON missions (number)`;

            yield* sql`CREATE TABLE IF NOT EXISTS provider_limits (
              agent_account_id TEXT NOT NULL REFERENCES agent_accounts(id) ON DELETE CASCADE,
              provider_id TEXT NOT NULL,
              usage TEXT NOT NULL,
              PRIMARY KEY (agent_account_id, provider_id)
            )`;

            yield* sql`CREATE TABLE IF NOT EXISTS mission_numbers (
              singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
              last INTEGER NOT NULL
            )`;

            yield* sql`INSERT OR IGNORE INTO mission_numbers (singleton, last) VALUES (1, 0)`;

            yield* sql`UPDATE missions
              SET number = (SELECT last FROM mission_numbers) + unnumbered.position
              FROM (
                SELECT missions.id, ROW_NUMBER() OVER (
                  ORDER BY COALESCE(
                    (SELECT NULLIF(created_at, '') FROM threads WHERE threads.id = missions.id),
                    last_activity_at
                  ), missions.rowid
                ) AS position
                FROM missions WHERE number IS NULL
              ) AS unnumbered
              WHERE missions.id = unnumbered.id`;

            yield* sql`UPDATE mission_numbers
              SET last = MAX(last, COALESCE((SELECT MAX(number) FROM missions), 0))`;

            yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS threads_agent_chat
              ON threads (bot_id) WHERE mission_id IS NULL`;

            const attachmentColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(attachments)`).map((column) => column.name);

            if (!attachmentColumns.includes("thread_id"))
              yield* sql`ALTER TABLE attachments ADD COLUMN thread_id TEXT REFERENCES threads(id)`;

            // SAFETY: idempotent and outside user_version, like devices, and created after the rename to Missions and Threads, which would otherwise rename its columns. A bot's engine session in a thread; it has no foreign keys, so it goes with its Mission by mission_id and with a rewind by thread_id.
            yield* sql`CREATE TABLE IF NOT EXISTS thread_agent_sessions (
              thread_id TEXT NOT NULL,
              bot_id TEXT NOT NULL,
              mission_id TEXT,
              session_id TEXT NOT NULL,
              cwd TEXT NOT NULL,
              PRIMARY KEY (thread_id, bot_id)
            )`;

            yield* sql`CREATE TABLE IF NOT EXISTS held_messages (
              id TEXT PRIMARY KEY,
              mission_id TEXT,
              thread_id TEXT NOT NULL,
              prompt TEXT NOT NULL,
              context_json TEXT NOT NULL,
              request_json TEXT NOT NULL,
              created_at TEXT NOT NULL
            )`;

            yield* sql`CREATE INDEX IF NOT EXISTS held_messages_thread ON held_messages (thread_id)`;

            yield* sql`CREATE TABLE IF NOT EXISTS mission_reports (
              id TEXT PRIMARY KEY,
              mission_id TEXT NOT NULL,
              bot_id TEXT NOT NULL,
              source TEXT NOT NULL,
              kind TEXT NOT NULL CHECK (kind IN ('done', 'failed', 'waiting')),
              detail TEXT,
              created_at TEXT NOT NULL,
              delivered_at TEXT,
              UNIQUE (source, bot_id)
            )`;

            const reportTableColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(mission_reports)`).map((column) => column.name);

            if (!reportTableColumns.includes("wakes"))
              yield* sql`ALTER TABLE mission_reports ADD COLUMN wakes INTEGER NOT NULL DEFAULT 0`;

            yield* sql`CREATE INDEX IF NOT EXISTS mission_reports_undelivered
              ON mission_reports (bot_id) WHERE delivered_at IS NULL`;

            yield* sql`CREATE TABLE IF NOT EXISTS agent_credentials (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              label TEXT NOT NULL,
              holder TEXT NOT NULL,
              sealed TEXT NOT NULL,
              updated_at TEXT NOT NULL,
              UNIQUE (holder, name)
            )`;

            const credentialColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(agent_credentials)`).map((column) => column.name);

            if (!credentialColumns.includes("shared_id"))
              yield* sql`ALTER TABLE agent_credentials ADD COLUMN shared_id TEXT`;

            yield* sql`CREATE TABLE IF NOT EXISTS ai_reviews (
              id TEXT PRIMARY KEY,
              item_key TEXT NOT NULL,
              status TEXT NOT NULL,
              review_json TEXT NOT NULL,
              created_at TEXT NOT NULL
            )`;

            yield* sql`CREATE INDEX IF NOT EXISTS ai_reviews_item ON ai_reviews (item_key)`;

            yield* sql`CREATE TABLE IF NOT EXISTS reading_guides (
              item_key TEXT PRIMARY KEY,
              unfinished INTEGER NOT NULL,
              guide_json TEXT NOT NULL
            )`;

            yield* sql`DROP TABLE IF EXISTS user_invites`;

            for (const table of ["missions", "drafts"] as const) {
              const present = (yield* sql<{
                name: string;
              }>`SELECT name FROM pragma_table_info(${table})`).map((column) => column.name);

              if (present.includes("created_by"))
                yield* sql.unsafe(`ALTER TABLE ${table} DROP COLUMN created_by`);
            }

            const deviceTableColumns = (yield* sql<{
              name: string;
            }>`PRAGMA table_info(devices)`).map((column) => column.name);

            if (deviceTableColumns.includes("user_id")) {
              yield* sql`DROP TABLE IF EXISTS devices_migrate`;
              yield* sql`CREATE TABLE devices_migrate (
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

              yield* sql`INSERT INTO devices_migrate
                (id, name, scopes, client_kind, platform, token_hash, created_at, last_seen_at,
                  last_seen_ip, revoked_at)
                SELECT id, name, scopes, client_kind, platform, token_hash, created_at, last_seen_at,
                  last_seen_ip, revoked_at
                FROM devices`;

              yield* sql`DROP TABLE devices`;
              yield* sql`ALTER TABLE devices_migrate RENAME TO devices`;
            }

            yield* sql`DROP TABLE IF EXISTS users`;

            yield* createMessageIndex;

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

  const openChat = (botId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const now = new Date().toISOString();

      yield* sql`INSERT INTO threads
        (id, mission_id, bot_id, created_at, last_activity_at, last_read_at)
        SELECT ${randomUUID()}, NULL, id, ${now}, ${now}, ${now} FROM bots
        WHERE id = ${botId} AND archived_at IS NULL
        ON CONFLICT DO NOTHING`;

      const [row] = yield* sql<{ id: string }>`SELECT id FROM threads
        WHERE bot_id = ${botId} AND mission_id IS NULL`;

      return row?.id ?? null;
    });

  const ensurePrimaryThread = (missionId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT OR IGNORE INTO threads
        (id, mission_id, created_at, last_activity_at, last_read_at)
      SELECT id, id, ${new Date().toISOString()}, last_activity_at, last_read_at FROM missions
      WHERE id = ${missionId} AND harness_id IS NOT NULL`;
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

  const setEndedRun = (threadId: string, ended: EndedRun | null) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`UPDATE threads SET ended_run_status = ${ended?.status ?? null},
        ended_run_at = ${ended?.endedAt ?? null} WHERE id = ${threadId}`;
    });

  const threadCut = (threadId: string, messageId: string, action: "rewind" | "fork") =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const refuse = (message: string) =>
        Effect.fail(
          action === "rewind" ? new ThreadRewindError(message) : new ThreadForkError(message),
        );

      const missionId = yield* threadOwner(threadId);

      if (missionId === null) return yield* Effect.fail(new Error("Thread no longer exists"));

      yield* ensurePrimaryThread(missionId);

      const [busy] = yield* sql`SELECT 1 FROM thread_runs
        WHERE thread_id = ${threadId} AND parent_run_id IS NULL
          AND status IN ('preparing', 'running', 'awaiting-approval')`;

      if (busy)
        return yield* refuse(
          action === "rewind"
            ? "Stop the agent before rewinding this chat."
            : "Stop the agent before forking this chat.",
        );

      const runs = yield* sql<{
        id: string;
        parentRunId: string | null;
        status: string;
        stored: string | null;
        checkpointSession: string | null;
        checkpoint: string | null;
      }>`SELECT id, parent_run_id AS parentRunId, status, checkpoint AS stored,
          json_extract(checkpoint, '$.sessionId') AS checkpointSession,
          json_extract(checkpoint, '$.at') AS checkpoint
        FROM thread_runs WHERE thread_id = ${threadId}`;

      const rows = yield* sql<{ event: string }>`SELECT event FROM thread_events
        WHERE thread_id = ${threadId} ORDER BY sequence`;

      const events = withoutRewoundRuns(
        rows.map((row) => Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(row.event)),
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
        return yield* refuse("This message is no longer part of the thread.");

      if (action === "fork" && target.role !== "assistant")
        return yield* refuse("Fork from one of the agent's responses.");

      const cut = roots.indexOf(target.runId) + (target.role === "user" ? 0 : 1);

      if (action === "rewind" && cut === roots.length)
        return yield* refuse("Nothing follows this message to rewind.");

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
          return yield* refuse(
            `Chef saved no ${action === "rewind" ? "rewind point" : "checkpoint"} for this part of the thread, so it can't ${action} here.`,
          );
      }

      return { missionId, runs, events, roots, cut, resume };
    });

  const threadRow = (threadId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [row] = yield* sql<{
        missionId: string | null;
        botId: string | null;
      }>`SELECT mission_id AS missionId, bot_id AS botId FROM threads WHERE id = ${threadId}`;

      if (row) return row;

      const missionId = yield* threadOwner(threadId);

      return missionId === null ? null : { missionId, botId: null };
    });

  const writeThreadEvent = (input: ThreadEventInput, threadId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [last] = yield* sql<{ sequence: number }>`SELECT COALESCE(MAX(sequence), 0) AS sequence
      FROM thread_events WHERE thread_id = ${threadId}`;

      const event = Schema.decodeUnknownSync(ThreadEvent)({
        ...input,
        sequence: (last?.sequence ?? 0) + 1,
        createdAt: new Date().toISOString(),
      });

      yield* sql`INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event)
      VALUES (${event.missionId}, ${threadId}, ${event.runId}, ${event.sequence}, ${JSON.stringify(event)})`;

      yield* indexThreadEvent(threadId, event);

      return event;
    });

  const exchangeStarter = (threadId: string, exchangeId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [started] = yield* sql<{ author: Author["type"] }>`SELECT
          COALESCE(json_extract(event, '$.author.type'), 'person') AS author
        FROM thread_events
        WHERE thread_id = ${threadId}
          AND json_extract(event, '$.type') = 'message-start'
          AND json_extract(event, '$.role') = 'user'
          AND json_extract(event, '$.messageId') = ${exchangeId}`;

      return started?.author ?? null;
    });

  const runAnswersUser = (runId: string, threadId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const messages = yield* sql<{ author: Author["type"]; exchangeId: string | null }>`SELECT
          COALESCE(json_extract(event, '$.author.type'), 'person') AS author,
          agent_messages.exchange_id AS exchangeId
        FROM thread_events LEFT JOIN agent_messages
          ON agent_messages.message_id = json_extract(event, '$.messageId')
            AND agent_messages.kind = 'answer'
        WHERE thread_events.run_id = ${runId}
          AND json_extract(event, '$.type') = 'message-start'
          AND json_extract(event, '$.role') = 'user'`;

      if (messages.some(({ author }) => author === "person")) return true;

      for (const { exchangeId } of messages)
        if (exchangeId !== null && (yield* exchangeStarter(threadId, exchangeId)) === "person")
          return true;

      return false;
    });

  const missionContinues = (missionId: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const waiting = yield* sql`SELECT id FROM missions
          WHERE id = ${missionId} AND handoff_json IS NOT NULL
        UNION ALL
        SELECT held_messages.id FROM held_messages
          JOIN agent_messages ON agent_messages.id = held_messages.id
          WHERE held_messages.mission_id = ${missionId} AND agent_messages.kind = 'collaboration'`;

      return waiting.length > 0;
    });

  const insertThreadEvent = (input: ThreadEventInput) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [run] = yield* sql<{
        status: string;
        parentRunId: string | null;
        threadId: string;
      }>`SELECT status, parent_run_id AS parentRunId, thread_id AS threadId
      FROM thread_runs WHERE id = ${input.runId} AND mission_id IS ${input.missionId}`;

      const accepts =
        input.type === "context-usage" ||
        (run !== undefined && ["preparing", "running", "awaiting-approval"].includes(run.status));

      if (!run || !accepts) return yield* Effect.fail(new Error("Invalid thread event transition"));

      const event = yield* writeThreadEvent(input, run.threadId);

      if (event.type === "run-status") {
        yield* sql`UPDATE thread_runs SET status = ${event.status} WHERE id = ${event.runId}`;

        const endedRun = run.parentRunId === null ? endedRunOf(event) : null;

        if (endedRun) yield* setEndedRun(run.threadId, endedRun);

        // SAFETY: activity marks a thread unread and drives the update sound and notification, so only a finished root run's output or a pending decision counts; starting, thinking, cancelling and child runs ending stay silent. So do a turn that hands its Mission to an agent about to continue it, a turn about to continue with a mentioned agent's answer, and an agent chat's turn nobody but Chef or another agent asked for.
        const ended =
          run.parentRunId === null && (event.status === "completed" || event.status === "failed");

        const produced =
          ended &&
          (event.missionId === null
            ? yield* runAnswersUser(event.runId, run.threadId)
            : event.status === "failed" || !(yield* missionContinues(event.missionId)));

        if (produced)
          yield* sql`UPDATE missions SET last_activity_at = ${event.createdAt} WHERE id = ${event.missionId}`;

        if (produced || event.status === "awaiting-approval")
          yield* sql`UPDATE threads SET last_activity_at = ${event.createdAt} WHERE id = ${run.threadId}`;
      }

      return event;
    });

  const insertFailedTurn = (missionId: string, message: string) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const runId = randomUUID();

      yield* ensurePrimaryThread(missionId);
      yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status)
        VALUES (${runId}, ${missionId}, ${missionId}, 'preparing')`;

      const event = yield* insertThreadEvent({
        missionId,
        runId,
        type: "run-status",
        status: "failed",
        message,
      });

      return { threadId: missionId, event };
    });

  const insertUserMessage = (
    missionId: string | null,
    runId: string,
    prompt: string,
    requested: ThreadRunContext,
    author?: Author,
    releases?: string,
  ) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const attachments: MessageAttachment[] = [];
      const [run] = yield* sql<{ threadId: string }>`SELECT thread_id AS threadId
        FROM thread_runs WHERE id = ${runId}`;

      const chatThreadId = missionId === null ? (run?.threadId ?? null) : null;

      if (releases !== undefined) yield* sql`DELETE FROM held_messages WHERE id = ${releases}`;

      const messageId = randomUUID();

      if (releases !== undefined)
        yield* sql`UPDATE agent_messages SET run_id = ${runId}, message_id = ${messageId}
          WHERE id = ${releases}`;

      const reportIds = (requested.reports ?? []).map((report) => report.reportId);

      if (reportIds.length > 0) {
        const delivered =
          yield* sql`UPDATE mission_reports SET delivered_at = ${new Date().toISOString()}
          WHERE id IN ${sql.in(reportIds)} AND delivered_at IS NULL RETURNING id`;

        if (delivered.length !== reportIds.length)
          return yield* Effect.fail(new ReportDeliveredError());
      }

      const wakeUpIds = (requested.pullRequests ?? []).map((wakeUp) => wakeUp.wakeUpId);

      if (wakeUpIds.length > 0) {
        const delivered =
          yield* sql`UPDATE pull_request_wake_ups SET delivered_at = ${new Date().toISOString()}
          WHERE id IN ${sql.in(wakeUpIds)} AND delivered_at IS NULL RETURNING id`;

        if (delivered.length !== wakeUpIds.length)
          return yield* Effect.fail(new WakeUpDeliveredError());
      }

      for (const attachmentId of requested.attachmentIds) {
        const [row] = yield* sql<{
          id: string;
          name: string;
          mediaType: string;
          size: number;
        }>`SELECT id, name, media_type AS mediaType, size FROM attachments
        WHERE id = ${attachmentId} AND mission_id IS NULL AND thread_id IS NULL`;

        if (!row) return yield* Effect.fail(new AttachmentUnavailableError());
        yield* sql`UPDATE attachments SET mission_id = ${missionId}, thread_id = ${chatThreadId}
          WHERE id = ${attachmentId}`;

        attachments.push(Schema.decodeUnknownSync(MessageAttachment)(row));
      }

      const context: MessageContext = messageContext(requested, attachments);
      const events: ThreadEvent[] = [];

      for (const event of [
        context.mentions.length ||
        context.attachments.length ||
        context.reports ||
        context.pullRequests ||
        context.reaction ||
        context.spoken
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

  const insertMissionReports = (report: {
    readonly missionId: string;
    readonly source: string;
    readonly kind: MissionReportKind;
    readonly detail: string | null;
  }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [mission] = yield* sql<{
        ownerBotId: string | null;
        starterBotId: string | null;
      }>`SELECT missions.owner_bot_id AS ownerBotId,
          COALESCE(missions.started_from_bot_id, origin.owner_bot_id) AS starterBotId
        FROM missions LEFT JOIN missions origin ON origin.id = missions.started_from_mission_id
        WHERE missions.id = ${report.missionId}`;

      if (!mission?.ownerBotId) return [];
      const { ownerBotId, starterBotId } = mission;
      const wakes = (botId: string) => botId !== ownerBotId;
      const candidates = [
        ownerBotId,
        ...(report.kind !== "waiting" && starterBotId ? [starterBotId] : []),
      ];

      const recipients = (yield* sql<{ id: string }>`SELECT id FROM bots
        WHERE id IN ${sql.in(candidates)} AND archived_at IS NULL`).map((bot) => bot.id);

      const createdAt = new Date().toISOString();

      yield* sql`DELETE FROM mission_reports
        WHERE mission_id = ${report.missionId} AND wakes = 0 AND delivered_at IS NULL`;

      for (const botId of recipients)
        yield* sql`INSERT OR IGNORE INTO mission_reports
            (id, mission_id, bot_id, source, kind, detail, created_at, wakes)
          VALUES (${randomUUID()}, ${report.missionId}, ${botId}, ${report.source}, ${report.kind},
            ${report.detail}, ${createdAt}, ${wakes(botId) ? 1 : 0})`;

      return recipients.filter(wakes);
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
        explorationModel: string | null;
        fallbacks: string | null;
      }>`SELECT agent_account_id AS agentAccountId, default_model AS defaultModel,
          default_effort AS defaultEffort, default_effort_auto AS defaultEffortAuto,
          auto_effort_ceiling AS autoEffortCeiling, title_model AS titleModel,
          exploration_model AS explorationModel, fallbacks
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
            ...(row?.fallbacks ? { fallbacks: decodeFallbacks(row.fallbacks) } : undefined),
            titleModel: row?.titleModel ?? null,
            ...(row?.explorationModel ? { explorationModel: row.explorationModel } : undefined),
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

          const rows = yield* sql<{
            worktreeSetup: string | null;
          }>`SELECT id, project_id AS projectId, name, repository_path AS repositoryPath,
        remote_url AS remoteUrl, provider, owner, avatar_url AS avatarUrl,
        base_branch AS baseBranch, worktree_setup AS worktreeSetup FROM repositories ORDER BY name, id`;

          const repositories = Schema.decodeUnknownSync(Schema.Array(StoredRepository))(
            rows.map(({ worktreeSetup, ...repository }) => ({
              ...repository,
              worktreeSetup:
                worktreeSetup === null
                  ? undefined
                  : Schema.decodeUnknownSync(WorktreeSetupJson)(worktreeSetup),
            })),
          );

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
            number: number;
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
            ownerBotId: string | null;
            startedFromMissionId: string | null;
            startedFromBotId: string | null;
            watchPullRequests: number | null;
          }>`
            SELECT id, number, project_id AS projectId, name, mode, harness_id AS harnessId,
              agent_account_id AS agentAccountId, model, effort, effort_auto AS effortAuto,
              approval_mode AS approvalMode, approval_yolo AS approvalYolo,
              last_activity_at AS lastActivityAt,
              last_read_at AS lastReadAt, archived_at AS archivedAt,
              parent_mission_id AS parentMissionId,
              owner_bot_id AS ownerBotId, started_from_mission_id AS startedFromMissionId,
              started_from_bot_id AS startedFromBotId, watch_pull_requests AS watchPullRequests
            FROM missions ORDER BY name, id`;

          const threads = yield* sql<{
            endedRunStatus: string | null;
            endedRunAt: string | null;
          }>`SELECT id, mission_id AS missionId, bot_id AS botId,
              created_at AS createdAt, last_activity_at AS lastActivityAt, last_read_at AS lastReadAt,
              ended_run_status AS endedRunStatus, ended_run_at AS endedRunAt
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
          }>`SELECT id, project_id AS projectId, title, body,
              created_at AS createdAt, updated_at AS updatedAt,
              launched_mission_id AS launchedMissionId, launched_at AS launchedAt
            FROM drafts ORDER BY created_at DESC, id`;

          const [brigade] = yield* sql<{
            defaultBotId: string | null;
          }>`SELECT default_bot_id AS defaultBotId FROM brigade_settings WHERE singleton = 1`;

          const heldMessages = yield* sql`SELECT id, mission_id AS missionId, thread_id AS threadId,
              prompt, context_json AS context
            FROM held_messages ORDER BY rowid`;

          const watches = yield* sql<{
            missionId: string;
            repositoryId: string;
            status: string;
            message: string | null;
            number: number | null;
            url: string | null;
            wakeUps: number;
          }>`SELECT mission_id AS missionId, repository_id AS repositoryId, status, message,
              number, url, wake_ups AS wakeUps
            FROM pull_request_watches ORDER BY mission_id, repository_id`;

          const lastWakeUps = yield* sql<{
            missionId: string;
            repositoryId: string;
            id: string;
            summary: string;
            createdAt: string;
          }>`SELECT mission_id AS missionId, repository_id AS repositoryId, id, summary,
              created_at AS createdAt
            FROM pull_request_wake_ups AS latest
            WHERE rowid = (SELECT rowid FROM pull_request_wake_ups AS other
              WHERE other.mission_id = latest.mission_id
                AND other.repository_id = latest.repository_id
              ORDER BY other.created_at DESC, other.rowid DESC LIMIT 1)`;

          const pullRequestWatches = Schema.decodeUnknownSync(Schema.Array(PullRequestWatch))(
            watches.map(({ number, url, ...watch }) => {
              const last = lastWakeUps.find(
                (wakeUp) =>
                  wakeUp.missionId === watch.missionId &&
                  wakeUp.repositoryId === watch.repositoryId,
              );

              return {
                ...watch,
                status:
                  watch.status === "watching" && watch.wakeUps >= pullRequestWakeUpLimit
                    ? "paused"
                    : watch.status,
                pullRequest: number !== null && url !== null ? { number, url } : null,
                lastWakeUp: last
                  ? { id: last.id, summary: last.summary, createdAt: last.createdAt }
                  : null,
              };
            }),
          );

          return {
            pullRequestWatches,
            heldMessages: Schema.decodeUnknownSync(Schema.Array(StoredHeldMessage))(heldMessages),
            bots: yield* readBots,
            defaultBotId: brigade?.defaultBotId ?? null,
            drafts: Schema.decodeUnknownSync(Schema.Array(Draft))(drafts),
            machine,
            agentAccounts: Schema.decodeUnknownSync(Schema.Array(AgentAccount))(agentAccounts),
            missions: Schema.decodeUnknownSync(Schema.Array(Mission))(
              missions.map(
                ({
                  effortAuto,
                  approvalMode,
                  approvalYolo,
                  startedFromMissionId,
                  startedFromBotId,
                  watchPullRequests,
                  ...mission
                }) => ({
                  ...mission,
                  watchPullRequests: watchPullRequests === null ? null : watchPullRequests === 1,
                  startedFrom:
                    startedFromMissionId !== null
                      ? { type: "mission", missionId: startedFromMissionId }
                      : startedFromBotId !== null
                        ? { type: "agent-chat", botId: startedFromBotId }
                        : null,
                  effortAuto: effortAuto === 1,
                  // SAFETY: the flag only widens a mission stored as auto; a build without YOLO that set it back to ask stays ask.
                  approvalMode:
                    approvalYolo === 1 && approvalMode === "auto" ? "yolo" : approvalMode,
                  workspaces: byMission.get(mission.id) ?? [],
                }),
              ),
            ),
            threads: Schema.decodeUnknownSync(Schema.Array(Thread))(
              threads.map(({ endedRunStatus, endedRunAt, ...thread }) => ({
                ...thread,
                lastEndedRun:
                  endedRunStatus === null ? null : { status: endedRunStatus, endedAt: endedRunAt },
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
    speechSettings: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            settings: string;
            sealed: string | null;
          }>`SELECT settings, api_key_sealed AS sealed FROM speech_settings WHERE singleton = 1`;

          return {
            settings: Schema.decodeUnknownOption(Schema.fromJsonString(SpeechSettings))(
              row?.settings,
            ).pipe(Option.getOrElse(() => defaultSpeechSettings)),
            sealedApiKey: row?.sealed ?? null,
          };
        }),
      ),
    setSpeechSettings: ({ settings, sealedApiKey }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const encoded = Schema.encodeSync(Schema.fromJsonString(SpeechSettings))(settings);

          yield* sql`INSERT INTO speech_settings (singleton, settings, api_key_sealed)
            VALUES (1, ${encoded}, ${sealedApiKey})
            ON CONFLICT(singleton) DO UPDATE
            SET settings = excluded.settings, api_key_sealed = excluded.api_key_sealed`;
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
    setAgentAccountExplorationModel: (agentAccountId, model) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows =
            yield* sql`INSERT INTO agent_account_settings (agent_account_id, exploration_model)
            SELECT id, ${model} FROM agent_accounts WHERE id = ${agentAccountId}
            ON CONFLICT(agent_account_id) DO UPDATE SET exploration_model = excluded.exploration_model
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
    setAgentAccountFallbacks: (agentAccountId, fallbacks) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`INSERT INTO agent_account_settings (agent_account_id, fallbacks)
            SELECT id, ${encodeFallbacks(fallbacks)} FROM agent_accounts WHERE id = ${agentAccountId}
            ON CONFLICT(agent_account_id) DO UPDATE SET fallbacks = excluded.fallbacks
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
    providerAccounts: (agentAccountId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{
            id: string;
            providerId: string;
            name: string;
            type: string;
            paused: number;
            signedOut: number;
            hint: string | null;
            plan: string | null;
            usage: string | null;
            limited: number;
            limitedUntil: number | null;
          }>`SELECT id, provider_id AS providerId, name, type, paused, signed_out AS signedOut, hint, plan,
              usage, limited, limited_until AS limitedUntil
            FROM provider_accounts WHERE agent_account_id = ${agentAccountId}
            ORDER BY provider_id, position, rowid`;

          return rows.map((row) => ({
            ...row,
            agentAccountId,
            type: Schema.decodeUnknownSync(ProviderCredentialTypeSchema)(row.type),
            paused: row.paused === 1,
            signedOut: row.signedOut === 1,
            limited: row.limited === 1,
            usage: row.usage === null ? null : decodeUsage(row.usage),
          }));
        }),
      ),
    providerSecret: (id) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql`SELECT type, sealed, sealed_for AS sealedFor
            FROM provider_accounts WHERE id = ${id}`;

          return row ? Schema.decodeUnknownSync(ProviderSecretSchema)(row) : null;
        }),
      ),
    saveProviderSecret: (account) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`INSERT INTO provider_accounts
            (id, agent_account_id, provider_id, name, position, type, sealed, updated_at)
            SELECT ${account.id}, id, ${account.providerId}, ${account.name},
              (SELECT COALESCE(MAX(position) + 1, 0) FROM provider_accounts
                WHERE agent_account_id = ${account.agentAccountId} AND provider_id = ${account.providerId}),
              ${account.type}, ${account.sealed}, ${new Date().toISOString()}
            FROM agent_accounts WHERE id = ${account.agentAccountId}
            ON CONFLICT(id) DO UPDATE SET type = excluded.type, sealed = excluded.sealed,
              sealed_for = 'account', signed_out = 0, updated_at = excluded.updated_at
            RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    updateProviderAccount: (agentAccountId, id, change) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const paused = change.paused === undefined ? null : change.paused ? 1 : 0;
          const rows =
            yield* sql`UPDATE provider_accounts SET name = COALESCE(${change.name ?? null}, name),
              paused = COALESCE(${paused}, paused)
            WHERE id = ${id} AND agent_account_id = ${agentAccountId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    saveProviderAccountState: (id, state) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if (state.signedOut !== undefined)
            yield* sql`UPDATE provider_accounts SET signed_out = ${state.signedOut ? 1 : 0} WHERE id = ${id}`;

          if (state.hint !== undefined)
            yield* sql`UPDATE provider_accounts SET hint = ${state.hint} WHERE id = ${id}`;

          if (state.plan !== undefined)
            yield* sql`UPDATE provider_accounts SET plan = ${state.plan} WHERE id = ${id}`;

          if (state.usage !== undefined)
            yield* sql`UPDATE provider_accounts
              SET usage = ${state.usage === null ? null : encodeUsage(state.usage)} WHERE id = ${id}`;

          if (state.limited !== undefined)
            yield* sql`UPDATE provider_accounts SET limited = ${state.limited ? 1 : 0},
              limited_until = ${state.limitedUntil ?? null} WHERE id = ${id}`;
        }),
      ),
    providerUsage: (agentAccountId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ providerId: string; usage: string }>`
            SELECT provider_id AS providerId, usage FROM provider_limits
            WHERE agent_account_id = ${agentAccountId}`;

          return new Map(rows.map((row) => [row.providerId, decodeUsage(row.usage)]));
        }),
      ),
    saveProviderUsage: (agentAccountId, providerId, usage) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          yield* sql`INSERT INTO provider_limits (agent_account_id, provider_id, usage)
            VALUES (${agentAccountId}, ${providerId}, ${encodeUsage(usage)})
            ON CONFLICT(agent_account_id, provider_id) DO UPDATE SET usage = excluded.usage`;
        }),
      ),
    orderProviderAccounts: (agentAccountId, providerId, ids) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const stored = yield* sql<{ id: string }>`SELECT id FROM provider_accounts
                WHERE agent_account_id = ${agentAccountId} AND provider_id = ${providerId}`;

              if (
                stored.length !== ids.length ||
                new Set(ids).size !== ids.length ||
                !stored.every(({ id }) => ids.includes(id))
              )
                return false;

              for (const [position, id] of ids.entries())
                yield* sql`UPDATE provider_accounts SET position = ${position} WHERE id = ${id}`;

              return true;
            }),
          );
        }),
      ),
    modelsInUse: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ model: string }>`
            SELECT model FROM missions WHERE model IS NOT NULL
            UNION SELECT model FROM bots WHERE model IS NOT NULL
            UNION SELECT default_model FROM agent_account_settings WHERE default_model IS NOT NULL
            UNION SELECT title_model FROM agent_account_settings WHERE title_model IS NOT NULL
            UNION SELECT exploration_model FROM agent_account_settings
              WHERE exploration_model IS NOT NULL
            UNION SELECT model_id FROM agent_account_models
            UNION SELECT json_extract(item.value, '$.model') FROM agent_account_settings,
              json_each(agent_account_settings.fallbacks, '$.models') AS item
              WHERE fallbacks IS NOT NULL`;

          return rows.map(({ model }) => model);
        }),
      ),
    replaceModels: (replacements) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          yield* sql.withTransaction(
            Effect.gen(function* () {
              for (const [model, next] of replacements) {
                yield* sql`UPDATE missions SET model = ${next} WHERE model = ${model}`;
                yield* sql`UPDATE bots SET model = ${next} WHERE model = ${model}`;
                yield* sql`UPDATE agent_account_settings SET default_model = ${next}
                  WHERE default_model = ${model}`;

                yield* sql`UPDATE agent_account_settings SET title_model = ${next}
                  WHERE title_model = ${model}`;

                yield* sql`UPDATE agent_account_settings SET exploration_model = ${next}
                  WHERE exploration_model = ${model}`;

                if (next !== null)
                  yield* sql`UPDATE OR IGNORE agent_account_models SET model_id = ${next}
                    WHERE model_id = ${model}`;

                yield* sql`DELETE FROM agent_account_models WHERE model_id = ${model}`;
              }

              const saved = yield* sql<{ id: string; fallbacks: string }>`
                SELECT agent_account_id AS id, fallbacks FROM agent_account_settings
                WHERE fallbacks IS NOT NULL`;

              for (const { id, fallbacks } of saved) {
                const settings = decodeFallbacks(fallbacks);
                const models = settings.models.flatMap((item) => {
                  const next = replacements.has(item.model)
                    ? replacements.get(item.model)
                    : item.model;

                  return next ? [{ ...item, model: next }] : [];
                });

                const unique = models.filter(
                  ({ model }, index) => models.findIndex((item) => item.model === model) === index,
                );

                yield* sql`UPDATE agent_account_settings
                  SET fallbacks = ${encodeFallbacks({ ...settings, models: unique })}
                  WHERE agent_account_id = ${id}`;
              }
            }),
          );
        }),
      ),
    deleteProviderAccount: (agentAccountId, id) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`DELETE FROM provider_accounts
            WHERE id = ${id} AND agent_account_id = ${agentAccountId}`;
        }),
      ),
    hasSealedSecrets: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql`SELECT 1 FROM provider_accounts
            UNION ALL SELECT 1 FROM mcp_servers WHERE secrets_sealed IS NOT NULL
            UNION ALL SELECT 1 FROM mcp_oauth_credentials
            UNION ALL SELECT 1 FROM plugin_data WHERE kind = 'secret'
            UNION ALL SELECT 1 FROM speech_settings WHERE api_key_sealed IS NOT NULL
            UNION ALL SELECT 1 FROM agent_credentials LIMIT 1`;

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
    createMcpServer: ({ settings, sealed, connector }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`INSERT INTO mcp_servers
            (name, namespace, description, transport_json, secrets_sealed, enabled, exposure, created_at,
              connector_json)
            VALUES (${settings.name}, ${settings.name.replaceAll("-", "_")}, ${settings.description},
              ${JSON.stringify(settings.transport)}, ${sealed}, ${settings.enabled ? 1 : 0},
              ${settings.exposure}, ${settings.createdAt},
              ${connector && Schema.encodeSync(ConnectorLinkJson)(connector)})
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
    followConnector: (name, from, to) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const rows = yield* sql`UPDATE mcp_servers SET description = ${to.description},
                transport_json = json_set(transport_json, '$.url', ${to.url}),
                connector_json = ${Schema.encodeSync(ConnectorLinkJson)(to)}
                WHERE name = ${name} AND description = ${from.description}
                  AND exposure = 'codemode' AND secrets_sealed IS NULL
                  AND json_extract(transport_json, '$.type') = 'http'
                  AND json_extract(transport_json, '$.url') = ${from.url}
                  AND json_array_length(transport_json, '$.headers') = 0
                  AND connector_json = ${Schema.encodeSync(ConnectorLinkJson)(from)}
                RETURNING name`;

              if (rows.length === 0) return false;

              yield* sql`DELETE FROM mcp_oauth_credentials
                WHERE server_name = ${name} AND server_url IS NOT ${to.url}`;

              return true;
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
    credentials: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`SELECT id, COALESCE(shared_id, id) AS sharedId, name, label,
            holder AS holderId, sealed,
            updated_at AS updatedAt
            FROM agent_credentials ORDER BY name, holder`;

          return decodeStoredCredentials(rows);
        }),
      ),
    saveCredentials: (credentials, supersedes) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          yield* sql.withTransaction(
            Effect.gen(function* () {
              for (const sharedId of new Set(credentials.map((credential) => credential.sharedId)))
                yield* sql`DELETE FROM agent_credentials
                  WHERE COALESCE(shared_id, id) = ${sharedId}`;

              for (const {
                id,
                sharedId,
                name,
                label,
                holderId,
                sealed,
                updatedAt,
              } of credentials) {
                yield* sql`INSERT INTO agent_credentials
                  (id, shared_id, name, label, holder, sealed, updated_at)
                  VALUES (${id}, ${sharedId}, ${name}, ${label}, ${holderId}, ${sealed}, ${updatedAt})
                  ON CONFLICT(holder, name) DO UPDATE SET label = excluded.label,
                    shared_id = excluded.shared_id, sealed = excluded.sealed, updated_at = excluded.updated_at`;

                if (supersedes !== null && supersedes !== holderId)
                  yield* sql`DELETE FROM agent_credentials
                    WHERE holder = ${supersedes} AND name = ${name}`;
              }
            }),
          );
        }),
      ),
    deleteCredential: (sharedId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`DELETE FROM agent_credentials
            WHERE COALESCE(shared_id, id) = ${sharedId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    plugins: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{
            id: string;
            source: string;
            root: string;
            enabled: number;
            parts_json: string | null;
          }>`SELECT id, source, root, enabled, parts_json FROM plugins ORDER BY position, id`;

          return rows.map(({ parts_json: parts, ...row }) => ({
            ...row,
            enabled: row.enabled !== 0,
            parts: parts === null ? null : decodePluginParts(parts),
          }));
        }),
      ),
    savePlugins: (plugins) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM plugins`;

              for (const [position, { id, source, root, enabled, parts }] of plugins.entries())
                yield* sql`INSERT INTO plugins (id, source, root, enabled, parts_json, position)
                  VALUES (${id}, ${source}, ${root}, ${enabled ? 1 : 0},
                    ${parts === null ? null : JSON.stringify(parts)}, ${position})`;
            }),
          );
        }),
      ),
    pluginData: (plugin, kind, key) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{ value: string }>`SELECT value FROM plugin_data
            WHERE plugin_id = ${plugin} AND kind = ${kind} AND key = ${key}`;

          return row?.value;
        }),
      ),
    pluginDataKeys: (plugin, kind) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ key: string }>`SELECT key FROM plugin_data
            WHERE plugin_id = ${plugin} AND kind = ${kind} ORDER BY key`;

          return rows.map((row) => row.key);
        }),
      ),
    savePluginData: (plugin, kind, key, value) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT INTO plugin_data (plugin_id, kind, key, value)
            VALUES (${plugin}, ${kind}, ${key}, ${value})
            ON CONFLICT(plugin_id, kind, key) DO UPDATE SET value = excluded.value`;
        }),
      ),
    deletePluginData: (plugin, entry) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if (entry)
            yield* sql`DELETE FROM plugin_data
              WHERE plugin_id = ${plugin} AND kind = ${entry.kind} AND key = ${entry.key}`;
          else yield* sql`DELETE FROM plugin_data WHERE plugin_id = ${plugin}`;
        }),
      ),
    pluginsWithData: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ id: string }>`SELECT DISTINCT plugin_id AS id FROM plugin_data`;

          return new Set(rows.map((row) => row.id));
        }),
      ),
    skillStates: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ directory: string; enabled: number }>`SELECT directory, enabled
            FROM skill_states`;

          return new Map(rows.map(({ directory, enabled }) => [directory, enabled !== 0]));
        }),
      ),
    setSkillEnabled: (directory, enabled) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT INTO skill_states (directory, enabled, updated_at)
            VALUES (${directory}, ${enabled ? 1 : 0}, ${new Date().toISOString()})
            ON CONFLICT(directory) DO UPDATE SET enabled = excluded.enabled,
              updated_at = excluded.updated_at`;
        }),
      ),
    pluginPackages: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ source: string }>`SELECT source FROM plugin_packages
            ORDER BY installed_at, source`;

          return rows.map(({ source }) => source);
        }),
      ),
    addPluginPackage: (source, replacing) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql.withTransaction(
            Effect.gen(function* () {
              for (const replaced of replacing)
                yield* sql`DELETE FROM plugin_packages WHERE source = ${replaced}`;

              yield* sql`INSERT OR IGNORE INTO plugin_packages (source, installed_at)
                VALUES (${source}, ${new Date().toISOString()})`;
            }),
          );
        }),
      ),
    removePluginPackage: (source) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`DELETE FROM plugin_packages WHERE source = ${source}`;
        }),
      ),
    marketplaceInstalls: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ install: string }>`SELECT install_json AS install
            FROM marketplace_installs ORDER BY kind, slug`;

          return rows.map(({ install }) => decodeMarketplaceInstall(install));
        }),
      ),
    saveMarketplaceInstall: (install) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT INTO marketplace_installs (kind, slug, install_json)
            VALUES (${install.kind}, ${install.slug}, ${JSON.stringify(install)})
            ON CONFLICT(kind, slug) DO UPDATE SET install_json = excluded.install_json`;
        }),
      ),
    deleteMarketplaceInstall: (kind, slug) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`DELETE FROM marketplace_installs WHERE kind = ${kind} AND slug = ${slug}`;
        }),
      ),
    marketplaceReady: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return (yield* sql`SELECT 1 FROM marketplace_ready`).length > 0;
        }),
      ),
    setMarketplaceReady: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`INSERT OR IGNORE INTO marketplace_ready (singleton) VALUES (1)`;
        }),
      ),
    connectorCatalog: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            automatic: number;
            listing: string | null;
          }>`SELECT automatic, listing_json AS listing FROM connector_catalog WHERE singleton = 1`;

          return {
            automatic: row?.automatic !== 0,
            listing: Option.getOrNull(
              Schema.decodeUnknownOption(ConnectorListingJson)(row?.listing),
            ),
          };
        }),
      ),
    setConnectorUpdates: (automatic) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`UPDATE connector_catalog SET automatic = ${automatic ? 1 : 0}
            WHERE singleton = 1`;
        }),
      ),
    saveConnectorListing: (listing) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE connector_catalog
            SET listing_json = ${Schema.encodeSync(ConnectorListingJson)(listing)}
            WHERE singleton = 1 AND automatic = 1 RETURNING singleton`;

          return rows.length !== 0;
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
    setRepositoryWorktreeSetup: (projectId, repositoryId, setup) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const stored = setup && Schema.encodeSync(WorktreeSetupJson)(setup);
          const rows = yield* sql`UPDATE repositories SET worktree_setup = ${stored}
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
              yield* sql`DELETE FROM held_messages WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM agent_messages
                WHERE origin_thread_id IN (SELECT id FROM threads WHERE mission_id IN (${missions}))
                  OR target_thread_id IN (SELECT id FROM threads WHERE mission_id IN (${missions}))`;

              yield* sql`DELETE FROM rule_proposals
                WHERE mission_id IN (${missions}) AND status = 'waiting'`;

              yield* sql`DELETE FROM mission_reports WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM pull_request_watches WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM pull_request_events WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM pull_request_wake_ups WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM thread_events WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM thread_runs WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM threads WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM attachments WHERE mission_id IN (${missions})`;
              yield* sql`DELETE FROM mission_workspaces WHERE project_id = ${projectId}`;
              yield* sql`DELETE FROM drafts WHERE project_id = ${projectId}`;
              yield* sql`UPDATE missions SET parent_mission_id = NULL
                WHERE parent_mission_id IN (${missions})`;

              yield* sql`UPDATE missions SET started_from_mission_id = NULL
                WHERE started_from_mission_id IN (${missions})`;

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
              yield* sql`DELETE FROM held_messages WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM agent_messages
                WHERE origin_thread_id IN (SELECT id FROM threads WHERE mission_id IN ${missions})
                  OR target_thread_id IN (SELECT id FROM threads WHERE mission_id IN ${missions})`;

              yield* sql`DELETE FROM rule_proposals
                WHERE mission_id IN ${missions} AND status = 'waiting'`;

              yield* sql`DELETE FROM mission_reports WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM pull_request_watches WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM pull_request_events WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM pull_request_wake_ups WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM thread_events WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM thread_runs WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM threads WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM attachments WHERE mission_id IN ${missions}`;
              yield* sql`DELETE FROM mission_workspaces WHERE mission_id IN ${missions}`;
              yield* sql`UPDATE drafts SET launched_mission_id = NULL
                WHERE launched_mission_id IN ${missions}`;

              yield* sql`UPDATE missions SET parent_mission_id = NULL
                WHERE parent_mission_id IN ${missions}`;

              yield* sql`UPDATE missions SET started_from_mission_id = NULL
                WHERE started_from_mission_id IN ${missions}`;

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
    beginThreadRun: (input, runId, prompt, create, requested, author, releases, handsOff = false) =>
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
                  owner_bot_id, started_from_mission_id, started_from_bot_id, number)
              VALUES (${mission.id}, ${mission.projectId}, ${mission.name}, ${mission.mode}, ${mission.harnessId},
                ${mission.agentAccountId}, ${mission.model}, ${mission.effort}, ${mission.effortAuto ? 1 : 0},
                ${yolo ? "auto" : mission.approvalMode}, ${yolo ? 1 : 0},
                ${legacyLayoutJson}, ${mission.lastActivityAt}, ${mission.lastReadAt},
                ${mission.archivedAt}, ${mission.parentMissionId},
                (SELECT id FROM bots WHERE id = ${mission.ownerBotId} AND archived_at IS NULL),
                ${mission.startedFrom?.type === "mission" ? mission.startedFrom.missionId : null},
                ${mission.startedFrom?.type === "agent-chat" ? mission.startedFrom.botId : null},
                ${yield* nextMissionNumber})`;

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
                yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status)
                VALUES (${runId}, ${mission.id}, ${mission.id}, 'preparing')`;

                const started = new Date().toISOString();

                yield* sql`UPDATE threads SET last_activity_at = ${started}, last_read_at = ${started}
                  WHERE id = ${mission.id}`;

                if (handsOff) {
                  const taken = yield* sql`UPDATE missions SET handoff_json = NULL
                    WHERE id = ${mission.id} AND handoff_json IS NOT NULL RETURNING id`;

                  if (taken.length === 0)
                    return yield* Effect.fail(new Error("This hand-off already started"));
                }

                return [
                  ...(handsOff
                    ? []
                    : yield* insertUserMessage(
                        mission.id,
                        runId,
                        prompt,
                        requested,
                        author,
                        releases,
                      )),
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
    beginChatRun: (threadId, runId, prompt, requested, author, releases) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              Effect.gen(function* () {
                const [thread] = yield* sql<{ id: string }>`SELECT threads.id FROM threads
                  JOIN bots ON bots.id = threads.bot_id
                  WHERE threads.id = ${threadId} AND threads.mission_id IS NULL
                    AND bots.archived_at IS NULL`;

                if (!thread)
                  return yield* Effect.fail(new Error("This agent chat is no longer open"));

                yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status)
                  VALUES (${runId}, NULL, ${threadId}, 'preparing')`;

                const started = new Date().toISOString();

                if (author?.type !== "chef")
                  yield* sql`UPDATE threads SET last_activity_at = ${started}, last_read_at = ${started}
                    WHERE id = ${threadId}`;

                return [
                  ...(yield* insertUserMessage(null, runId, prompt, requested, author, releases)),
                  yield* insertThreadEvent({
                    type: "run-status",
                    status: "preparing",
                    message: null,
                    missionId: null,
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
    appendUserMessage: (missionId, runId, prompt, requested, author, releases) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              insertUserMessage(missionId, runId, prompt, requested, author, releases),
            );
          }),
        )
        .then(
          Exit.match({
            onSuccess: (events) => events,
            onFailure: (cause) => Promise.reject(Cause.squash(cause)),
          }),
        ),
    holdMessage: (input, request) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const message = Schema.decodeUnknownSync(HeldMessage)(input);

          yield* sql`INSERT INTO held_messages (id, mission_id, thread_id, prompt, context_json,
              request_json, created_at)
            VALUES (${message.id}, ${message.missionId}, ${message.threadId}, ${message.prompt},
              ${JSON.stringify(message.context)}, ${request}, ${new Date().toISOString()})`;
        }),
      ),
    heldRequests: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql<{ id: string; request: string }>`SELECT id, request_json AS request
            FROM held_messages WHERE thread_id = ${threadId} ORDER BY rowid`;
        }),
      ),
    heldThreads: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return (yield* sql<{ threadId: string }>`SELECT DISTINCT thread_id AS threadId
            FROM held_messages`).map((row) => row.threadId);
        }),
      ),
    recordMissionReport: (report) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(insertMissionReports(report));
        }),
      ),
    undeliveredReports: ({ wakes, botId }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return Schema.decodeUnknownSync(Schema.Array(MissionReport))(
            yield* sql`SELECT ${sql.unsafe(reportColumns)} FROM mission_reports
              JOIN missions ON missions.id = mission_reports.mission_id
              WHERE mission_reports.delivered_at IS NULL AND mission_reports.wakes = ${wakes ? 1 : 0}
                AND (${botId ?? null} IS NULL OR mission_reports.bot_id = ${botId ?? null})
              ORDER BY mission_reports.created_at, mission_reports.rowid`,
          );
        }),
      ),
    exchangeStarter: (threadId, exchangeId) =>
      runtime.runPromise(exchangeStarter(threadId, exchangeId)),
    setMissionWatchPullRequests: (missionId, watch) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const value = watch === null ? null : watch ? 1 : 0;
          const rows = yield* sql`UPDATE missions SET watch_pull_requests = ${value}
            WHERE id = ${missionId} RETURNING id`;

          return rows.length !== 0;
        }),
      ),
    pullRequestWatch: (missionId, repositoryId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            status: PullRequestWatchStatus;
            url: string | null;
            state: string | null;
            wakeUps: number;
            startedAt: string;
          }>`SELECT status, url, state_json AS state, wake_ups AS wakeUps, started_at AS startedAt
            FROM pull_request_watches
            WHERE mission_id = ${missionId} AND repository_id = ${repositoryId}`;

          return row ? { missionId, repositoryId, ...row } : null;
        }),
      ),
    savePullRequestWatch: (update) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const now = new Date().toISOString();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [before] = yield* sql<{
                status: string;
                message: string | null;
                number: number | null;
                url: string | null;
              }>`SELECT status, message, number, url FROM pull_request_watches
                WHERE mission_id = ${update.missionId} AND repository_id = ${update.repositoryId}`;

              const url = update.pullRequest?.url ?? before?.url ?? null;
              const number = update.pullRequest?.number ?? before?.number ?? null;

              yield* sql`INSERT INTO pull_request_watches (mission_id, repository_id, status,
                  message, number, url, state_json, wake_ups, started_at, checked_at)
                VALUES (${update.missionId}, ${update.repositoryId}, ${update.status},
                  ${update.message}, ${number}, ${url}, ${update.state}, 0, ${now}, ${now})
                ON CONFLICT (mission_id, repository_id) DO UPDATE SET
                  status = excluded.status,
                  message = excluded.message,
                  number = excluded.number,
                  wake_ups = CASE WHEN pull_request_watches.url IS excluded.url
                    THEN pull_request_watches.wake_ups ELSE 0 END,
                  url = excluded.url,
                  state_json = COALESCE(excluded.state_json, pull_request_watches.state_json),
                  checked_at = excluded.checked_at`;

              return (
                before?.status !== update.status ||
                before.message !== update.message ||
                before.number !== number ||
                before.url !== url
              );
            }),
          );
        }),
      ),
    handledPullRequestEvents: (missionId, url, keys) =>
      runtime.runPromise(
        Effect.gen(function* () {
          if (keys.length === 0) return new Set<string>();
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ key: string }>`SELECT event_key AS key
            FROM pull_request_events
            WHERE mission_id = ${missionId} AND url = ${url} AND event_key IN ${sql.in(keys)}`;

          return new Set(rows.map((row) => row.key));
        }),
      ),
    recordPullRequestEvents: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const now = new Date().toISOString();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const record = (key: string, wakeUpId: string | null) =>
                sql`INSERT OR IGNORE INTO pull_request_events
                    (mission_id, url, event_key, wake_up_id, created_at)
                  VALUES (${input.missionId}, ${input.url}, ${key}, ${wakeUpId}, ${now})
                  RETURNING event_key`;

              for (const key of input.silent) yield* record(key, null);

              const { wake } = input;

              if (!wake || wake.keys.length === 0) return "recorded" as const;

              const [watch] = yield* sql<{ wakeUps: number }>`SELECT wake_ups AS wakeUps
                FROM pull_request_watches
                WHERE mission_id = ${input.missionId} AND repository_id = ${input.repositoryId}
                  AND url = ${input.url}`;

              if (!watch) return "recorded" as const;
              if (watch.wakeUps >= pullRequestWakeUpLimit) return "paused" as const;

              const fresh: string[] = [];

              for (const key of wake.keys)
                if ((yield* record(key, wake.wakeUp.wakeUpId)).length > 0) fresh.push(key);

              if (fresh.length === 0) return "recorded" as const;

              yield* sql`UPDATE pull_request_watches SET wake_ups = wake_ups + 1
                WHERE mission_id = ${input.missionId} AND repository_id = ${input.repositoryId}`;

              yield* sql`INSERT INTO pull_request_wake_ups (id, mission_id, repository_id, url,
                  prompt, summary, wake_up_json, created_at)
                VALUES (${wake.wakeUp.wakeUpId}, ${input.missionId}, ${input.repositoryId},
                  ${input.url}, ${wake.prompt}, ${wake.summary},
                  ${Schema.encodeSync(Schema.fromJsonString(PullRequestWakeUp))(wake.wakeUp)},
                  ${now})`;

              return "woken" as const;
            }),
          );
        }),
      ),
    undeliveredWakeUps: (missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{
            id: string;
            missionId: string;
            prompt: string;
            wakeUp: string;
          }>`SELECT id, mission_id AS missionId, prompt, wake_up_json AS wakeUp
            FROM pull_request_wake_ups
            WHERE delivered_at IS NULL
              AND (${missionId ?? null} IS NULL OR mission_id = ${missionId ?? null})
            ORDER BY created_at, rowid`;

          return rows.map((row) => ({
            ...row,
            wakeUp: Schema.decodeUnknownSync(Schema.fromJsonString(PullRequestWakeUp))(row.wakeUp),
          }));
        }),
      ),
    resetPullRequestWakeUps: (missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql`UPDATE pull_request_watches SET wake_ups = 0
            WHERE mission_id = ${missionId} AND wake_ups > 0 RETURNING mission_id`;

          return rows.length > 0;
        }),
      ),
    stopPullRequestWatches: (watched) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const kept = new Set(
                watched.map((watch) => `${watch.missionId}\u0000${watch.repositoryId}`),
              );

              const rows = yield* sql<{
                missionId: string;
                repositoryId: string;
              }>`SELECT mission_id AS missionId, repository_id AS repositoryId
                FROM pull_request_watches`;

              const pending = yield* sql<{
                id: string;
                missionId: string;
                repositoryId: string;
              }>`SELECT id, mission_id AS missionId, repository_id AS repositoryId
                FROM pull_request_wake_ups WHERE delivered_at IS NULL`;

              const stopped = rows.filter(
                (row) => !kept.has(`${row.missionId}\u0000${row.repositoryId}`),
              );

              const dropped = pending.filter(
                (row) => !kept.has(`${row.missionId}\u0000${row.repositoryId}`),
              );

              for (const row of stopped)
                yield* sql`DELETE FROM pull_request_watches
                  WHERE mission_id = ${row.missionId} AND repository_id = ${row.repositoryId}`;

              if (dropped.length > 0)
                yield* sql`DELETE FROM pull_request_wake_ups
                  WHERE id IN ${sql.in(dropped.map((row) => row.id))}`;

              return stopped.length > 0 || dropped.length > 0;
            }),
          );
        }),
      ),
    releaseHeldMessage: (id) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const released = yield* sql`DELETE FROM held_messages WHERE id = ${id} RETURNING id`;

          return released.length > 0;
        }),
      ),
    removeReaction: (missionId, threadId, runId, { messageId, emoji }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            writeThreadEvent(
              { type: "reaction-removed", missionId, runId, messageId, emoji },
              threadId,
            ),
          );
        }),
      ),
    sendAgentMessage: (input) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const held = Schema.decodeUnknownSync(HeldMessage)(input.held.message);

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const now = new Date();
              const createdAt = now.toISOString();
              let exchangeId: string;

              if (input.answers !== null) {
                const [asked] = yield* sql<{ exchangeId: string }>`UPDATE agent_messages
                  SET status = 'answered'
                  WHERE id = ${input.answers} AND status = 'asked'
                  RETURNING exchange_id AS exchangeId`;

                if (!asked) return "answered-already" as const;
                exchangeId = asked.exchangeId;
              } else {
                const [latest] = yield* sql<{ exchangeId: string | null }>`SELECT COALESCE((
                        SELECT exchange_id FROM agent_messages
                        WHERE message_id = json_extract(thread_events.event, '$.messageId')
                      ), json_extract(thread_events.event, '$.messageId')) AS exchangeId
                      FROM thread_events
                      WHERE thread_id = ${input.originThreadId}
                        AND json_extract(event, '$.type') = 'message-start'
                        AND json_extract(event, '$.role') = 'user'
                      ORDER BY sequence DESC LIMIT 1`;

                exchangeId = latest?.exchangeId ?? randomUUID();
              }

              if (input.kind === "message") {
                const [reset] = yield* sql<{
                  resetAt: string | null;
                }>`SELECT MAX(reset_at) AS resetAt
                  FROM agent_message_resets
                  WHERE bot_id IN (${input.senderBotId}, ${input.peer})`;

                const since = reset?.resetAt ?? "";
                const [exchange] = yield* sql<{ count: number; repeated: number }>`SELECT
                    COUNT(*) AS count,
                    COALESCE(SUM(sender_bot_id = ${input.senderBotId} AND text = ${input.text}), 0)
                      AS repeated
                  FROM agent_messages
                  WHERE exchange_id = ${exchangeId} AND created_at > ${since}`;

                const windowStart = new Date(
                  now.getTime() - agentMessageLimits.rateWindowMs,
                ).toISOString();

                const [pair] = yield* sql<{ count: number }>`SELECT COUNT(*) AS count
                  FROM agent_messages
                  WHERE ((sender_bot_id = ${input.senderBotId} AND peer = ${input.peer})
                      OR (sender_bot_id = ${input.peer} AND peer = ${input.senderBotId}))
                    AND created_at > ${since > windowStart ? since : windowStart}`;

                const stop: AgentMessageStop | null =
                  (exchange?.repeated ?? 0) > 0
                    ? "repeat"
                    : (exchange?.count ?? 0) >= agentMessageLimits.exchange
                      ? "exchange"
                      : (pair?.count ?? 0) >= agentMessageLimits.rate
                        ? "rate"
                        : null;

                if (stop) return stop;
              }

              yield* sql`INSERT INTO agent_messages (id, kind, sender_bot_id, sender_name, peer,
                  origin_thread_id, target_thread_id, exchange_id, text, ask, status, answers,
                  created_at)
                VALUES (${input.id}, ${input.kind}, ${input.senderBotId}, ${input.senderName},
                  ${input.peer}, ${input.originThreadId}, ${input.targetThreadId}, ${exchangeId},
                  ${input.text}, ${input.ask ? 1 : 0}, ${input.ask ? "asked" : "sent"},
                  ${input.answers}, ${createdAt})`;

              yield* sql`INSERT INTO held_messages (id, mission_id, thread_id, prompt, context_json,
                  request_json, created_at)
                VALUES (${held.id}, ${held.missionId}, ${held.threadId}, ${held.prompt},
                  ${JSON.stringify(held.context)}, ${input.held.request}, ${createdAt})`;

              return "sent" as const;
            }),
          );
        }),
      ),
    agentMessage: (id) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<AgentMessageRow>`SELECT ${sql.unsafe(agentMessageColumns)}
            FROM agent_messages WHERE id = ${id}`;

          return row ? storedAgentMessage(row) : null;
        }),
      ),
    pendingAsks: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<AgentMessageRow>`SELECT ${sql.unsafe(agentMessageColumns)}
            FROM agent_messages
            WHERE status = 'asked' AND run_id IS NOT NULL
              AND (${threadId ?? null} IS NULL OR target_thread_id = ${threadId ?? null})
            ORDER BY created_at`;

          return rows.map(storedAgentMessage);
        }),
      ),
    resetAgentMessages: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          yield* sql`INSERT INTO agent_message_resets (bot_id, reset_at)
            VALUES (${botId}, ${new Date().toISOString()})
            ON CONFLICT (bot_id) DO UPDATE SET reset_at = excluded.reset_at`;
        }),
      ),
    stageAttachment: (attachment, owner) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const staged = Schema.decodeUnknownSync(MessageAttachment)(attachment);
          const missionId = owner?.kind === "mission" ? owner.missionId : null;
          const threadId = owner?.kind === "chat" ? owner.threadId : null;

          yield* sql`INSERT INTO attachments (id, mission_id, thread_id, name, media_type, size, created_at)
          VALUES (${staged.id}, ${missionId}, ${threadId}, ${staged.name}, ${staged.mediaType}, ${staged.size}, ${new Date().toISOString()})`;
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
          WHERE id = ${attachmentId} AND mission_id IS NULL AND thread_id IS NULL`;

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
    chatAttachment: (threadId, attachmentId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{
            id: string;
            name: string;
            mediaType: string;
            size: number;
          }>`SELECT id, name, media_type AS mediaType, size FROM attachments
          WHERE id = ${attachmentId} AND thread_id = ${threadId} AND mission_id IS NULL`;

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
              WHERE mission_id IS NULL AND thread_id IS NULL
                AND created_at < ${stagedBefore.toISOString()}`;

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
              WHERE id = ${parentRunId} AND mission_id IS ${missionId} AND parent_run_id IS NULL`;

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
    threadMission: (threadId) => runtime.runPromise(threadOwner(threadId)),
    thread: (threadId) => runtime.runPromise(threadRow(threadId)),
    agentChat: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{ id: string }>`SELECT id FROM threads
            WHERE bot_id = ${botId} AND mission_id IS NULL`;

          return row?.id ?? null;
        }),
      ),
    openAgentChat: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(openChat(botId));
        }),
      ),
    changeMissionOwner: (change) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [mission] = yield* sql<{
                ownerBotId: string | null;
                harnessId: string | null;
              }>`SELECT owner_bot_id AS ownerBotId, harness_id AS harnessId
                FROM missions WHERE id = ${change.missionId}`;

              if (!mission || mission.harnessId === null || mission.ownerBotId !== change.from)
                return null;

              const ids = [change.from, change.to].filter((id) => id !== null);
              const bots =
                ids.length === 0
                  ? []
                  : yield* sql<{ id: string; name: string }>`SELECT id, name FROM bots
                    WHERE id IN ${sql.in(ids)} AND archived_at IS NULL`;

              const reference = (botId: string | null) => {
                const bot = bots.find((item) => item.id === botId);

                return bot ? { botId: bot.id, name: bot.name } : null;
              };

              const from = reference(change.from);
              const to = reference(change.to);

              if ((change.from !== null && !from) || (change.to !== null && !to)) return null;

              const handOff =
                change.handOff && change.note !== null
                  ? Schema.encodeSync(Schema.fromJsonString(PendingHandOff))({
                      author: change.author,
                      from,
                      note: change.note,
                    })
                  : null;

              yield* sql`UPDATE missions SET owner_bot_id = ${change.to}, handoff_json = ${handOff}
                WHERE id = ${change.missionId}`;

              if (change.settings)
                yield* sql`UPDATE missions SET model = ${change.settings.model},
                  effort = ${change.settings.effort}, effort_auto = ${change.settings.effortAuto ? 1 : 0}
                  WHERE id = ${change.missionId}`;

              yield* ensurePrimaryThread(change.missionId);

              const chats = [];

              for (const botId of new Set(ids)) {
                const chat = yield* openChat(botId);

                if (chat) chats.push(chat);
              }

              const recorded: RecordedEvent[] = [];

              for (const threadId of [change.missionId, ...chats]) {
                const runId = randomUUID();
                const missionId = threadId === change.missionId ? change.missionId : null;

                yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status)
                  VALUES (${runId}, ${missionId}, ${threadId}, 'completed')`;

                const event = yield* writeThreadEvent(
                  {
                    type: "owner-changed",
                    missionId,
                    runId,
                    author: change.author,
                    changedMissionId: change.missionId,
                    from,
                    to,
                    note: change.note ?? undefined,
                  },
                  threadId,
                );

                recorded.push({ threadId, event });
              }

              return recorded;
            }),
          );
        }),
      ),
    pendingHandOff: (missionId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{ handOff: string | null }>`SELECT handoff_json AS handOff
            FROM missions WHERE id = ${missionId}`;

          return row?.handOff
            ? Option.getOrNull(
                Schema.decodeUnknownOption(Schema.fromJsonString(PendingHandOff))(row.handOff),
              )
            : null;
        }),
      ),
    pendingHandOffs: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return (yield* sql<{ id: string }>`SELECT id FROM missions
            WHERE handoff_json IS NOT NULL`).map((row) => row.id);
        }),
      ),
    failHandOff: (missionId, message) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const dropped = yield* sql`UPDATE missions SET handoff_json = NULL
                WHERE id = ${missionId} AND handoff_json IS NOT NULL RETURNING id`;

              return dropped.length === 0 ? null : yield* insertFailedTurn(missionId, message);
            }),
          );
        }),
      ),
    failCollaboration: (heldId, message) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [dropped] = yield* sql<{ missionId: string | null }>`DELETE FROM held_messages
                WHERE id = ${heldId} RETURNING mission_id AS missionId`;

              return dropped?.missionId
                ? yield* insertFailedTurn(dropped.missionId, message)
                : null;
            }),
          );
        }),
      ),
    missionContinues: (missionId) => runtime.runPromise(missionContinues(missionId)),
    agentChatPage: (threadId, before) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const thread = yield* threadRow(threadId);

              if (!thread || thread.missionId !== null)
                return yield* Effect.fail(new Error("This agent chat no longer exists"));

              const [last] = yield* sql<{
                sequence: number;
              }>`SELECT COALESCE(MAX(sequence), 0) AS sequence FROM thread_events
              WHERE thread_id = ${threadId}`;

              const watermark = last?.sequence ?? 0;
              const end = before ?? watermark + 1;

              if (!Number.isSafeInteger(end) || end < 1 || end > watermark + 1)
                return yield* Effect.fail(new Error("Invalid agent chat page cursor"));

              const starts = yield* sql<{ start: number }>`SELECT MIN(e.sequence) AS start
                FROM thread_events e JOIN thread_runs r ON r.id = e.run_id
                WHERE e.thread_id = ${threadId} AND r.parent_run_id IS NULL AND e.sequence < ${end}
                GROUP BY e.run_id ORDER BY start DESC LIMIT ${agentChatPageRuns}`;

              const oldest = starts
                .filter(
                  ({ start }, index) =>
                    index < agentChatPageLeastRuns || end - start <= agentChatPageEvents,
                )
                .at(-1);

              const cursor = oldest?.start ?? end;
              const rows = yield* sql<{ event: string }>`SELECT event FROM thread_events
                WHERE thread_id = ${threadId} AND sequence >= ${cursor} AND sequence < ${end}
                ORDER BY sequence`;

              const [earlier] = yield* sql`SELECT 1 FROM thread_events
                WHERE thread_id = ${threadId} AND sequence < ${cursor} LIMIT 1`;

              return {
                events: rows.map((row) =>
                  Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(row.event),
                ),
                cursor,
                watermark,
                more: earlier !== undefined,
              };
            }),
          );
        }),
      ),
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
    forgeItemMissions: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql<ForgeItemMissionLink>`SELECT m.id AS missionId,
              json_extract(e.event, '$.createdAt') AS startedAt,
              json_extract(mention.value, '$.target.hostname') AS hostname,
              json_extract(mention.value, '$.target.repository') AS repository,
              json_extract(mention.value, '$.target.kind') AS kind,
              json_extract(mention.value, '$.target.number') AS number
            FROM missions m
              JOIN thread_events e ON e.thread_id = m.id AND e.sequence <= ${openingEvents}
              JOIN json_each(e.event, '$.context.mentions') mention
            WHERE m.archived_at IS NULL
              AND json_extract(e.event, '$.type') = 'message-start'
              AND json_extract(e.event, '$.role') = 'user'
              AND json_extract(mention.value, '$.target.type') = 'forge-item'`;
        }),
      ),
    threadReplay: (threadId, after) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              if ((yield* threadRow(threadId)) === null)
                return yield* Effect.fail(new Error("Thread no longer exists"));

              const [last] = yield* sql<{
                sequence: number;
              }>`SELECT COALESCE(MAX(sequence), 0) AS sequence FROM thread_events
              WHERE thread_id = ${threadId}`;

              const watermark = last?.sequence ?? 0;

              if (!Number.isSafeInteger(after) || after < 0 || after > watermark)
                return yield* Effect.fail(new Error("Invalid thread replay cursor"));

              const rows = yield* sql<{ event: string }>`SELECT event FROM thread_events
          WHERE thread_id = ${threadId} AND sequence > ${after} ORDER BY sequence LIMIT ${threadReplayEvents}`;

              const events = rows.map((row) =>
                Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(row.event),
              );

              return { events, cursor: events.at(-1)?.sequence ?? after, watermark };
            }),
          );
        }),
      ),
    recentMessages: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const runs = yield* sql<{ id: string }>`SELECT e.run_id AS id
            FROM thread_events e JOIN thread_runs r ON r.id = e.run_id
            WHERE e.thread_id = ${threadId} AND r.parent_run_id IS NULL
              AND e.run_id NOT IN (
                SELECT dropped.value FROM thread_events rewind,
                  json_each(rewind.event, '$.runIds') dropped
                WHERE rewind.thread_id = ${threadId}
                  AND json_extract(rewind.event, '$.type') = 'thread-rewound')
            GROUP BY e.run_id ORDER BY MIN(e.sequence) DESC LIMIT ${recentMessageRuns}`;

          if (runs.length === 0) return [];

          const rows = yield* sql<{ event: string }>`SELECT event FROM thread_events
            WHERE thread_id = ${threadId} AND run_id IN ${sql.in(runs.map((run) => run.id))}
              AND json_extract(event, '$.type') IN ('message-start', 'message-delta')
            ORDER BY sequence`;

          const messages = new Map<string, RecentMessage>();

          for (const row of rows) {
            const event = Schema.decodeUnknownSync(Schema.fromJsonString(ThreadEvent))(row.event);

            if (event.type === "message-start")
              messages.set(event.messageId, {
                messageId: event.messageId,
                role: event.role,
                text: "",
              });

            if (event.type !== "message-delta") continue;
            const message = messages.get(event.messageId);

            if (message) message.text += event.text;
          }

          return [...messages.values()];
        }),
      ),
    searchMessages: (query, missionsOnly = false) =>
      runtime.runPromise(searchMessages(query, missionsOnly)),
    indexStoredMessages: () => runtime.runPromise(indexBacklog),
    threadSession: (threadId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          if ((yield* threadRow(threadId)) === null)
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
              'engine', COALESCE(
                (SELECT harness_id FROM missions WHERE missions.id = threads.mission_id),
                (SELECT harness_id FROM bots WHERE bots.id = threads.bot_id)),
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
                const { missionId, runs, events, roots, cut, resume } = yield* threadCut(
                  threadId,
                  messageId,
                  "rewind",
                );

                const dropped = new Set(roots.slice(cut));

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

                yield* sql`DELETE FROM rule_proposals
                  WHERE status = 'waiting' AND run_id IN ${sql.in([...dropped])}`;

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

                yield* setEndedRun(threadId, lastEndedRun(events, new Set(roots.slice(0, cut))));

                yield* sql`INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event)
                  VALUES (${missionId}, ${threadId}, ${event.runId}, ${event.sequence}, ${JSON.stringify(event)})`;

                yield* indexThreadEvent(threadId, event);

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
    forkThread: ({ threadId, messageId, mission: input, cwd }) =>
      runtime
        .runPromiseExit(
          Effect.gen(function* () {
            const fork = Schema.decodeUnknownSync(Mission)(input);
            const yolo = fork.approvalMode === "yolo";
            const sql = yield* SqlClient.SqlClient;

            return yield* sql.withTransaction(
              Effect.gen(function* () {
                const { missionId, runs, events, roots, cut, resume } = yield* threadCut(
                  threadId,
                  messageId,
                  "fork",
                );

                const kept = new Set(roots.slice(0, cut));

                for (let grown = true; grown;) {
                  grown = false;

                  for (const run of runs)
                    if (!kept.has(run.id) && run.parentRunId && kept.has(run.parentRunId)) {
                      kept.add(run.id);
                      grown = true;
                    }
                }

                const copied = events.filter(
                  (event) =>
                    kept.has(event.runId) &&
                    event.type !== "rule-proposed" &&
                    event.type !== "rule-refused",
                );

                const written = copied.map((event) => JSON.stringify(event));
                const attachments = yield* sql<{
                  id: string;
                  name: string;
                  mediaType: string;
                  size: number;
                }>`SELECT id, name, media_type AS mediaType, size FROM attachments
                  WHERE mission_id = ${missionId}`;

                const forked = attachments
                  .filter((attachment) => written.some((text) => text.includes(attachment.id)))
                  .map((attachment) => ({ ...attachment, to: randomUUID() }));

                const renamed = new Map([
                  ...[...kept].map((id) => [id, randomUUID()] as const),
                  ...forked.map((attachment) => [attachment.id, attachment.to] as const),
                ]);

                const now = new Date().toISOString();

                yield* sql`INSERT INTO missions
                  (id, project_id, name, mode, harness_id, agent_account_id, model, effort, effort_auto, approval_mode,
                    approval_yolo, layout_json, last_activity_at, last_read_at, archived_at, parent_mission_id,
                    owner_bot_id, started_from_mission_id, started_from_bot_id, number)
                  VALUES (${fork.id}, ${fork.projectId}, ${fork.name}, ${fork.mode}, ${fork.harnessId},
                    ${fork.agentAccountId}, ${fork.model}, ${fork.effort}, ${fork.effortAuto ? 1 : 0},
                    ${yolo ? "auto" : fork.approvalMode}, ${yolo ? 1 : 0},
                    ${legacyLayoutJson}, ${fork.lastActivityAt}, ${fork.lastReadAt},
                    NULL, ${fork.parentMissionId},
                    (SELECT id FROM bots WHERE id = ${fork.ownerBotId} AND archived_at IS NULL),
                    NULL, NULL, ${yield* nextMissionNumber})`;

                yield* saveWorkspaces(fork);
                yield* ensurePrimaryThread(fork.id);
                yield* setEndedRun(fork.id, lastEndedRun(events, new Set(roots.slice(0, cut))));

                if (resume)
                  yield* sql`UPDATE threads SET resume_token = json_object(
                      'engine', ${fork.harnessId}, 'value', ${resume.sessionId},
                      'cwd', ${cwd}, 'resumeAt', ${resume.at}
                    ) WHERE id = ${fork.id}`;

                for (const id of kept) {
                  const run = runs.find((item) => item.id === id);

                  if (!run) continue;

                  yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status, parent_run_id, checkpoint)
                    VALUES (${renamed.get(id) ?? null}, ${fork.id}, ${fork.id}, ${run.status},
                      ${run.parentRunId === null ? null : (renamed.get(run.parentRunId) ?? null)},
                      ${run.stored})`;
                }

                for (const attachment of forked)
                  yield* sql`INSERT INTO attachments (id, mission_id, thread_id, name, media_type, size, created_at)
                    VALUES (${attachment.to}, ${fork.id}, NULL, ${attachment.name}, ${attachment.mediaType},
                      ${attachment.size}, ${now})`;

                for (const [index, text] of written.entries()) {
                  const event = Schema.decodeUnknownSync(ThreadEvent)({
                    ...JSON.parse(
                      [...renamed].reduce((moved, [from, to]) => moved.replaceAll(from, to), text),
                    ),
                    missionId: fork.id,
                    sequence: index + 1,
                  });

                  yield* sql`INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event)
                    VALUES (${fork.id}, ${fork.id}, ${event.runId}, ${event.sequence}, ${JSON.stringify(event)})`;

                  yield* indexThreadEvent(fork.id, event);
                }

                return forked.map((attachment) => ({ from: attachment.id, to: attachment.to }));
              }),
            );
          }),
        )
        .then(
          Exit.match({
            onSuccess: (forked) => forked,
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
                missionId: string | null;
                reported: number;
              }>`SELECT id, mission_id AS missionId,
            (mission_id IS NOT NULL AND parent_run_id IS NULL) AS reported
          FROM thread_runs
          WHERE status IN ('preparing', 'running', 'awaiting-approval')`;

              for (const run of runs) {
                yield* insertThreadEvent({
                  missionId: run.missionId,
                  runId: run.id,
                  type: "run-status",
                  status: "interrupted",
                  message:
                    "The local service stopped during this run. Send a follow-up to resume the thread.",
                });

                if (run.reported && run.missionId !== null)
                  yield* insertMissionReports({
                    missionId: run.missionId,
                    source: run.id,
                    kind: "failed",
                    detail:
                      "Chef stopped while the mission was working, so its turn was interrupted. It resumes only when someone sends the mission a message.",
                  });
              }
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
    aiReviews: (itemKey) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ review: string }>`SELECT review_json AS review FROM ai_reviews
            WHERE item_key = ${itemKey} ORDER BY created_at DESC, rowid DESC`;

          return rows.map(({ review }) => decodeAiReview(review));
        }),
      ),
    aiReview: (reviewId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{ review: string }>`SELECT review_json AS review FROM ai_reviews
            WHERE id = ${reviewId}`;

          return row ? decodeAiReview(row.review) : null;
        }),
      ),
    runningAiReviews: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ review: string }>`SELECT review_json AS review FROM ai_reviews
            WHERE status = 'running'`;

          return rows.map(({ review }) => decodeAiReview(review));
        }),
      ),
    saveAiReview: (itemKey, review) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const encoded = JSON.stringify(Schema.encodeSync(AiReview)(review));

          yield* sql`INSERT INTO ai_reviews (id, item_key, status, review_json, created_at)
            VALUES (${review.id}, ${itemKey}, ${review.status}, ${encoded}, ${review.createdAt})
            ON CONFLICT (id) DO UPDATE SET status = excluded.status,
              review_json = excluded.review_json`;
        }),
      ),
    readingGuide: (itemKey) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<{ guide: string }>`SELECT guide_json AS guide
            FROM reading_guides WHERE item_key = ${itemKey}`;

          return row ? decodeReadingGuide(row.guide) : null;
        }),
      ),
    unfinishedReadingGuides: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ guide: string }>`SELECT guide_json AS guide
            FROM reading_guides WHERE unfinished = 1`;

          return rows.map(({ guide }) => decodeReadingGuide(guide));
        }),
      ),
    saveReadingGuide: (itemKey, guide, unfinished) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const encoded = JSON.stringify(Schema.encodeSync(ReadingGuide)(guide));

          yield* sql`INSERT INTO reading_guides (item_key, unfinished, guide_json)
            VALUES (${itemKey}, ${unfinished ? 1 : 0}, ${encoded})
            ON CONFLICT (item_key) DO UPDATE SET unfinished = excluded.unfinished,
              guide_json = excluded.guide_json`;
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
    deleteBot: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [bot] = yield* sql`SELECT id FROM bots WHERE id = ${botId}`;

              if (!bot) return null;
              const [chat] = yield* sql<{ id: string }>`SELECT id FROM threads
                WHERE bot_id = ${botId} AND mission_id IS NULL`;

              const chatThreadId = chat?.id ?? null;
              const attachmentIds = (yield* sql<{ id: string }>`SELECT id FROM attachments
                WHERE thread_id = ${chatThreadId} AND mission_id IS NULL`).map((row) => row.id);

              yield* sql`DELETE FROM thread_agent_sessions
                WHERE bot_id = ${botId} OR thread_id = ${chatThreadId}`;

              yield* sql`DELETE FROM held_messages WHERE thread_id = ${chatThreadId}`;
              yield* sql`DELETE FROM agent_messages
                WHERE sender_bot_id = ${botId} OR peer = ${botId}
                  OR origin_thread_id = ${chatThreadId} OR target_thread_id = ${chatThreadId}`;

              yield* sql`DELETE FROM agent_message_resets WHERE bot_id = ${botId}`;

              yield* sql`DELETE FROM mission_reports WHERE bot_id = ${botId}`;
              yield* sql`DELETE FROM agent_changes WHERE bot_id = ${botId}`;
              yield* sql`DELETE FROM rule_proposals
                WHERE bot_id = ${botId} AND status <> 'waiting'`;

              yield* sql`DELETE FROM thread_events WHERE thread_id = ${chatThreadId}`;
              yield* sql`DELETE FROM thread_runs WHERE thread_id = ${chatThreadId}`;
              yield* sql`DELETE FROM attachments WHERE thread_id = ${chatThreadId} AND mission_id IS NULL`;
              yield* sql`DELETE FROM threads WHERE id = ${chatThreadId}`;
              yield* sql`UPDATE brigade_settings SET default_bot_id = NULL WHERE default_bot_id = ${botId}`;
              yield* sql`UPDATE missions SET started_from_bot_id = NULL WHERE started_from_bot_id = ${botId}`;
              yield* sql`DELETE FROM agent_credentials WHERE holder = ${botId}`;
              yield* sql`DELETE FROM bots WHERE id = ${botId}`;

              return { chatThreadId, attachmentIds };
            }),
          );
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
              yield* sql`UPDATE missions SET owner_bot_id = NULL, handoff_json = NULL
                WHERE owner_bot_id = ${botId}`;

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
    recordAgentChanges: ({ runId, changes, instructions }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [run] = yield* sql<{ threadId: string }>`SELECT thread_id AS threadId
                FROM thread_runs WHERE id = ${runId} AND mission_id IS NULL`;

              if (!run) return yield* Effect.fail(new Error("The agent's chat run is gone"));

              if (instructions) {
                const updated = yield* sql`UPDATE bots SET instructions = ${instructions.after}
                  WHERE id = ${instructions.botId} AND instructions = ${instructions.before}
                    AND archived_at IS NULL
                  RETURNING id`;

                if (updated.length === 0) return null;
              }

              const createdAt = new Date().toISOString();
              const events: ThreadEvent[] = [];

              for (const input of changes) {
                const change = decodeAgentChange({ ...input, createdAt, undoneAt: null });

                yield* sql`INSERT INTO agent_changes (id, bot_id, thread_id, run_id, kind, created,
                    target, summary, before, after, created_at)
                  VALUES (${change.id}, ${change.botId}, ${run.threadId}, ${runId}, ${change.kind},
                    ${change.created ? 1 : 0}, ${change.target}, ${change.summary}, ${change.before},
                    ${change.after}, ${createdAt})`;

                events.push(
                  yield* insertThreadEvent({
                    missionId: null,
                    runId,
                    type: "agent-learned",
                    changeId: change.id,
                    kind: change.kind,
                    created: change.created,
                    target: change.target,
                    summary: change.summary,
                  }),
                );
              }

              return events;
            }),
          );
        }),
      ),
    agentChange: (changeId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<AgentChangeRow>`SELECT ${sql.unsafe(agentChangeColumns)}
            FROM agent_changes WHERE id = ${changeId}`;

          return row ? agentChangeOf(row) : null;
        }),
      ),
    undoneAgentChanges: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<AgentChangeRow>`SELECT ${sql.unsafe(agentChangeColumns)}
            FROM agent_changes WHERE bot_id = ${botId} AND undone_at IS NOT NULL
            ORDER BY undone_at DESC LIMIT ${undoneAgentChangeLimit}`;

          return rows.map(agentChangeOf);
        }),
      ),
    undoAgentChange: (changeId, instructions) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [change] = yield* sql<{ botId: string; threadId: string; runId: string }>`
                UPDATE agent_changes SET undone_at = ${new Date().toISOString()}
                WHERE id = ${changeId} AND undone_at IS NULL
                RETURNING bot_id AS botId, thread_id AS threadId, run_id AS runId`;

              if (!change) return null;

              if (instructions) {
                const updated = yield* sql`UPDATE bots SET instructions = ${instructions.after}
                  WHERE id = ${change.botId} AND instructions = ${instructions.before}
                  RETURNING id`;

                if (updated.length === 0) return yield* Effect.fail(new AgentChangeConflict());
              }

              const [mission] = yield* sql<{ id: string }>`SELECT mission_id AS id FROM threads
                WHERE id = ${change.threadId} AND mission_id IS NOT NULL`;

              if (mission) {
                const event = yield* writeThreadEvent(
                  {
                    type: "agent-change-undone",
                    missionId: mission.id,
                    runId: change.runId,
                    changeId,
                  },
                  change.threadId,
                );

                return { threadId: change.threadId, event };
              }

              const runId = randomUUID();

              yield* sql`INSERT INTO thread_runs (id, mission_id, thread_id, status)
                VALUES (${runId}, NULL, ${change.threadId}, 'completed')`;

              const event = yield* writeThreadEvent(
                { type: "agent-change-undone", missionId: null, runId, changeId },
                change.threadId,
              );

              return { threadId: change.threadId, event };
            }),
          );
        }),
      ),
    proposeRule: ({ id, botId, missionId, runId, rule }) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`INSERT INTO rule_proposals
                  (id, bot_id, mission_id, run_id, rule, status, created_at)
                VALUES (${id}, ${botId}, ${missionId}, ${runId}, ${rule}, 'waiting',
                  ${new Date().toISOString()})`;

              return yield* insertThreadEvent({
                missionId,
                runId,
                type: "rule-proposed",
                proposalId: id,
                rule,
              });
            }),
          );
        }),
      ),
    ruleProposal: (proposalId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [row] = yield* sql<RuleProposal>`SELECT id, bot_id AS botId,
              mission_id AS missionId, run_id AS runId, rule, status
            FROM rule_proposals WHERE id = ${proposalId}`;

          return row ?? null;
        }),
      ),
    waitingRules: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ rule: string }>`SELECT rule FROM rule_proposals
            WHERE bot_id = ${botId} AND status = 'waiting'`;

          return rows.map((row) => row.rule);
        }),
      ),
    declinedRules: (botId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const rows = yield* sql<{ rule: string }>`
            SELECT rule, answered_at AS declinedAt FROM rule_proposals
              WHERE bot_id = ${botId} AND status = 'refused'
            UNION
            SELECT summary AS rule, undone_at AS declinedAt FROM agent_changes
              WHERE bot_id = ${botId} AND kind = 'rule' AND undone_at IS NOT NULL
            UNION
            SELECT rule_proposals.rule, agent_changes.undone_at AS declinedAt FROM rule_proposals
              JOIN agent_changes ON agent_changes.id = rule_proposals.change_id
              WHERE rule_proposals.bot_id = ${botId} AND agent_changes.undone_at IS NOT NULL
            ORDER BY declinedAt DESC`;

          return [...new Set(rows.map((row) => row.rule))];
        }),
      ),
    saveRuleProposal: (proposalId, input, instructions) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const createdAt = new Date().toISOString();
              const change = decodeAgentChange({ ...input, createdAt, undoneAt: null });

              const [proposal] = yield* sql<{ missionId: string; runId: string }>`
                UPDATE rule_proposals
                SET status = 'saved', change_id = ${change.id}, answered_at = ${createdAt}
                WHERE id = ${proposalId} AND status = 'waiting'
                RETURNING mission_id AS missionId, run_id AS runId`;

              if (!proposal) return null;

              const updated = yield* sql`UPDATE bots SET instructions = ${instructions.after}
                WHERE id = ${change.botId} AND instructions = ${instructions.before}
                  AND archived_at IS NULL
                RETURNING id`;

              if (updated.length === 0) return yield* Effect.fail(new AgentChangeConflict());

              const [run] = yield* sql<{ threadId: string }>`SELECT thread_id AS threadId
                FROM thread_runs WHERE id = ${proposal.runId}`;

              if (!run) return yield* Effect.fail(new Error("The proposal's run is gone"));

              yield* sql`INSERT INTO agent_changes (id, bot_id, thread_id, run_id, kind, created,
                  target, summary, before, after, created_at)
                VALUES (${change.id}, ${change.botId}, ${run.threadId}, ${proposal.runId},
                  ${change.kind}, ${change.created ? 1 : 0}, ${change.target}, ${change.summary},
                  ${change.before}, ${change.after}, ${createdAt})`;

              const event = yield* writeThreadEvent(
                {
                  ...proposal,
                  type: "agent-learned",
                  proposalId,
                  changeId: change.id,
                  kind: change.kind,
                  created: change.created,
                  target: change.target,
                  summary: change.summary,
                },
                run.threadId,
              );

              return { threadId: run.threadId, event };
            }),
          );
        }),
      ),
    refuseRuleProposal: (proposalId) =>
      runtime.runPromise(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const [proposal] = yield* sql<{ missionId: string; runId: string }>`
                UPDATE rule_proposals
                SET status = 'refused', answered_at = ${new Date().toISOString()}
                WHERE id = ${proposalId} AND status = 'waiting'
                RETURNING mission_id AS missionId, run_id AS runId`;

              if (!proposal) return null;

              const [run] = yield* sql<{ threadId: string }>`SELECT thread_id AS threadId
                FROM thread_runs WHERE id = ${proposal.runId}`;

              if (!run) return yield* Effect.fail(new Error("The proposal's run is gone"));

              const event = yield* writeThreadEvent(
                { ...proposal, type: "rule-refused", proposalId },
                run.threadId,
              );

              return { threadId: run.threadId, event };
            }),
          );
        }),
      ),
    close: () => runtime.dispose(),
  };
}
