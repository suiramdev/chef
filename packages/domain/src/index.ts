import { Match, Schema, Struct } from "effect";

export const UUID = Schema.String.check(Schema.isGUID());

export const MachineName = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(64));

export type MachineName = typeof MachineName.Type;

export const Machine = Schema.Struct({
  id: Schema.String,
  name: MachineName,
  platform: Schema.String,
});

export type Machine = typeof Machine.Type;

export const ProjectId = UUID;
export const ProjectName = Schema.String.check(Schema.isPattern(/\S/));
export const ForgeProvider = Schema.Literals(["github", "gitlab", "gitea", "forgejo"]);

export type ForgeProvider = typeof ForgeProvider.Type;

export const ForgeHostname = Schema.String.check(
  Schema.isPattern(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/),
  Schema.isMaxLength(253),
);

export const ForgeHost = Schema.Struct({ provider: ForgeProvider, hostname: ForgeHostname });

export type ForgeHost = typeof ForgeHost.Type;

export const ForgeSignIn = Schema.Struct({
  hostname: ForgeHostname,
  login: Schema.NullOr(Schema.String),
});

export type ForgeSignIn = typeof ForgeSignIn.Type;

export const ForgeStatus = Schema.Struct({
  provider: ForgeProvider,
  cli: Schema.Literals(["installed", "missing", "unavailable"]),
  signIns: Schema.Array(ForgeSignIn),
});

export type ForgeStatus = typeof ForgeStatus.Type;

export const Repository = Schema.Struct({
  id: UUID,
  name: Schema.String,
  repositoryPath: Schema.String,
  remoteUrl: Schema.NullOr(Schema.String),
  provider: Schema.NullOr(ForgeProvider),
  owner: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
  baseBranch: Schema.NullOr(Schema.String),
});

export type Repository = typeof Repository.Type;

export const RepositoryLocation = Repository.mapFields(Struct.omit(["id", "baseBranch"])).pipe(
  Schema.fieldsAssign({ gitDirectory: Schema.String }),
);

export type RepositoryLocation = typeof RepositoryLocation.Type;

export const projectImageByteLimit = 192 * 1024;

export const ProjectImage = Schema.String.check(
  Schema.isPattern(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
  Schema.isMaxLength(Math.ceil((projectImageByteLimit * 4) / 3) + 32),
);

export const Project = Schema.Struct({
  id: ProjectId,
  name: Schema.String,
  image: Schema.NullOr(ProjectImage),
  archivedAt: Schema.NullOr(Schema.String),
  repositories: Schema.Array(Repository),
});

export type Project = typeof Project.Type;

export const MissionId = UUID;

export const BotId = UUID;

export const botNameLimit = 64;

export const BotName = Schema.String.check(
  Schema.isPattern(/\S/),
  Schema.isMaxLength(botNameLimit),
);

export const defaultAgentName = "Pi";
// SAFETY: the product presents the default agent as an absence of agent; Pi still runs behind it and keeps defaultAgentName in prompts and the daemon.
export const noAgentLabel = "No agent";

export const nameList = (names: ReadonlyArray<string>): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;

export const agentAvatarIds = [
  "egg",
  "rocket",
  "magnifier",
  "shield",
  "palette",
  "book",
  "mug",
  "cat",
  "ghost",
  "cloud",
  "star",
  "sprout",
  "lightbulb",
  "chat",
  "brain",
  "bull",
  "controller",
  "watering-can",
  "crown",
  "laptop",
  "hatching-egg",
] as const;

export const AgentAvatarId = Schema.Literals(agentAvatarIds);

export type AgentAvatarId = typeof AgentAvatarId.Type;

export const piAvatar: AgentAvatarId = "egg";

export const botAvatarIds = agentAvatarIds.filter((id) => id !== piAvatar);

export function botAvatar(bot: { readonly id: string; readonly avatar: AgentAvatarId | null }) {
  if (bot.avatar) return bot.avatar;
  let hash = 0;

  for (const character of bot.id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;

  return botAvatarIds[hash % botAvatarIds.length]!;
}

export const HarnessId = Schema.Literals(["pi"]);

export type HarnessId = typeof HarnessId.Type;

export const AgentHarnessId = Schema.Literals(["pi"]);

export type AgentHarnessId = typeof AgentHarnessId.Type;

export const AgentAccountName = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(64));

export type AgentAccountName = typeof AgentAccountName.Type;

export const AgentAccount = Schema.Struct({
  id: UUID,
  harnessId: AgentHarnessId,
  name: AgentAccountName,
});

export type AgentAccount = typeof AgentAccount.Type;

// SAFETY: a sealed value is an AES-256-GCM envelope `v1:<iv>:<tag>:<ciphertext>` in base64; only the daemon holds its key.
export const SealedSecret = Schema.String.check(
  Schema.isPattern(
    /^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/,
  ),
  Schema.isMaxLength(131_200),
);

export const EngineCapabilities = Schema.Struct({
  session: Schema.Struct({ resume: Schema.Boolean, rewind: Schema.Boolean }),
  turns: Schema.Struct({ interrupt: Schema.Boolean, steer: Schema.Boolean, queue: Schema.Boolean }),
  streaming: Schema.Struct({ text: Schema.Boolean, reasoning: Schema.Boolean }),
  approvals: Schema.Struct({
    command: Schema.Boolean,
    fileEdit: Schema.Boolean,
    questions: Schema.Boolean,
  }),
  options: Schema.Struct({ modelSelection: Schema.Boolean, effort: Schema.Boolean }),
  usage: Schema.Struct({ tokens: Schema.Boolean }),
  tools: Schema.Struct({
    delegation: Schema.Boolean,
    structuredOutput: Schema.Boolean,
    images: Schema.Boolean,
    restrictTools: Schema.Boolean,
  }),
});

export type EngineCapabilities = typeof EngineCapabilities.Type;

export const ModelId = Schema.String.check(Schema.isPattern(/^\S+$/), Schema.isMaxLength(256));

export type ModelId = typeof ModelId.Type;

export const EffortLevel = Schema.Literals([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

export type EffortLevel = typeof EffortLevel.Type;

// SAFETY: these are the classifier/decision model API families Chef recognizes for its own built-in operations such as Auto effort resolution; Pi calls such models ClassifierModel. They are configured like any other provider but never offered as conversation models, and matched by API family rather than a provider id, so Jev (TypeSafe), Clef (Cloudflare), GPT-6 Luna (OpenAI decisions), on-device classifiers, and the same models reached through gateways (OpenRouter, Vercel) all qualify, whatever provider routes them.
export const classifierModelApis: ReadonlySet<string> = new Set([
  "typesafe-system-one",
  "cloudflare-workers-ai-system-one",
  "openai-decisions",
  "llama-cpp-classify",
]);

export function isClassifierModelApi(api: string): boolean {
  return classifierModelApis.has(api);
}

// SAFETY: EffortLevel is an ordered ladder from no reasoning to the most; the rank is its position, used to filter and clamp Auto resolution so it never offers or returns a level outside the allowed band.
export const effortLevelOrder: readonly EffortLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export function effortRank(level: EffortLevel): number {
  return effortLevelOrder.indexOf(level);
}

// SAFETY: Auto never bills the top tier by default; a provider's ceiling caps it at xhigh so only a manually chosen level reaches max, mirroring how a deliberate escalation is the only path to the most expensive reasoning.
export const defaultAutoEffortCeiling: EffortLevel = "xhigh";

// SAFETY: Auto never drops below light reasoning for a real task; off and minimal stay reachable only through a manual choice.
export const autoEffortFloor: EffortLevel = "low";

export const EffortChangeReason = Schema.Literals(["initial", "steer", "tool-failures", "agent"]);

export const effortNoteLimit = 280;

export type EffortChangeReason = typeof EffortChangeReason.Type;

export const EffortDirection = Schema.Literals(["raise", "lower"]);

export type EffortDirection = typeof EffortDirection.Type;

// SAFETY: "yolo" skips every permission, guards included, like --dangerously-skip-permissions; only the agent's questions still ask.
export const ApprovalMode = Schema.Literals(["ask", "auto", "yolo"]);

export type ApprovalMode = typeof ApprovalMode.Type;

// SAFETY: YOLO is only ever the developer's own choice in Settings; a cook sheet, which an assistant model can draft, carries ask or auto.
export const BotApprovalMode = Schema.Literals(["ask", "auto"]);

export type BotApprovalMode = typeof BotApprovalMode.Type;

export const ModelPreference = Schema.Struct({
  id: ModelId,
  name: Schema.NullOr(Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(128))),
  custom: Schema.Boolean,
  favorite: Schema.Boolean,
  enabled: Schema.Boolean,
});

export type ModelPreference = typeof ModelPreference.Type;

export const AgentAccountSettings = Schema.Struct({
  agentAccountId: UUID,
  models: Schema.Array(ModelPreference).check(Schema.isMaxLength(256)),
  defaultModel: Schema.NullOr(ModelId),
  defaultEffort: Schema.NullOr(EffortLevel),
  // SAFETY: Auto defers the default effort to a classifier model at run time; it sits beside defaultEffort so the stored level stays a real EffortLevel (or null) and the CHECK constraints never change. Absent decodes as false.
  defaultEffortAuto: Schema.optional(Schema.Boolean),
  // SAFETY: the highest level Auto may resolve to for this provider; absent means defaultAutoEffortCeiling (xhigh), keeping Auto one tier below max unless a provider opts in.
  autoEffortCeiling: Schema.optional(EffortLevel),
  titleModel: Schema.NullOr(ModelId),
});

export type AgentAccountSettings = typeof AgentAccountSettings.Type;

export const rephraseInstructionsLimit = 4000;

export const RephraseSettings = Schema.Struct({
  enabled: Schema.Boolean,
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  includeImages: Schema.Boolean,
  instructions: Schema.String.check(Schema.isMaxLength(rephraseInstructionsLimit)),
});

export type RephraseSettings = typeof RephraseSettings.Type;

export const defaultRephraseSettings: RephraseSettings = {
  enabled: true,
  model: null,
  effort: null,
  includeImages: true,
  instructions: "",
};

export const PromptDelivery = Schema.Literals(["queue", "steer"]);

export type PromptDelivery = typeof PromptDelivery.Type;

export const GenerativeUiMode = Schema.Literals(["off", "when-asked", "auto"]);

export type GenerativeUiMode = typeof GenerativeUiMode.Type;

export const ThreadSettings = Schema.Struct({
  busyDelivery: PromptDelivery,
  // SAFETY: settings saved before this field existed decode without it; absent means "auto", the mode every new thread already started in.
  approvalMode: Schema.optional(ApprovalMode),
  // SAFETY: settings saved before generative UI existed decode without it; absent means "when-asked".
  generativeUi: Schema.optional(GenerativeUiMode),
});

export type ThreadSettings = typeof ThreadSettings.Type;

export const defaultThreadSettings: ThreadSettings = {
  busyDelivery: "queue",
  approvalMode: "auto",
  generativeUi: "when-asked",
};

export function threadApprovalMode(settings: ThreadSettings): ApprovalMode {
  return settings.approvalMode ?? "auto";
}

export function threadGenerativeUi(settings: ThreadSettings): GenerativeUiMode {
  return settings.generativeUi ?? "when-asked";
}

// SAFETY: an interface is an OpenUI Lang program the agent showed through Chef's show_ui tool; the daemon validates it and enforces these limits before it reaches a thread.
export const interfaceProgramLimit = 32768;

export const interfaceTitleLimit = 120;

export const interfacesPerReply = 2;

export const openuiReferenceToolName = "openui_reference";

export const showUiToolName = "show_ui";

// SAFETY: Chef's own presentation tools; a thread shows what they produce, never them as agent work.
export const generativeUiToolNames: ReadonlySet<string> = new Set([
  openuiReferenceToolName,
  showUiToolName,
]);

export const AgentModel = Schema.Struct({
  id: ModelId,
  name: Schema.String,
  description: Schema.String,
  reasoning: Schema.Boolean,
  effortLevels: Schema.Array(EffortLevel),
});

export type AgentModel = typeof AgentModel.Type;

export const AgentAccountModels = Schema.Struct({
  agentAccountId: UUID,
  status: Schema.Literals(["available", "unavailable"]),
  models: Schema.Array(AgentModel),
  defaultModel: Schema.NullOr(ModelId),
  // SAFETY: true when this account can reach a classifier model, so the composer may offer Auto effort. Absent decodes as false.
  hasClassifier: Schema.optional(Schema.Boolean),
  message: Schema.NullOr(Schema.String),
});

export type AgentAccountModels = typeof AgentAccountModels.Type;

export const AgentAccountStatus = Schema.Struct({
  agentAccountId: UUID,
  available: Schema.Boolean,
  authentication: Schema.Literals(["ready", "required", "unknown"]),
  authKind: Schema.Literals(["api-key", "other", "unknown"]),
  identity: Schema.NullOr(Schema.String),
  version: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
});

export type AgentAccountStatus = typeof AgentAccountStatus.Type;

export const ModelProviderId = Schema.String.check(
  Schema.isPattern(/^\S+$/),
  Schema.isMaxLength(256),
);

export const ModelProviderLoginMethod = Schema.Literals(["oauth", "api_key"]);

export type ModelProviderLoginMethod = typeof ModelProviderLoginMethod.Type;

export const AgentAccountLoginPrompt = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["text", "secret", "select", "manual_code"]),
  message: Schema.String,
  placeholder: Schema.NullOr(Schema.String),
  options: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      description: Schema.NullOr(Schema.String),
    }),
  ),
});

export type AgentAccountLoginPrompt = typeof AgentAccountLoginPrompt.Type;

export const AgentAccountProviderLogin = Schema.Struct({
  providerId: ModelProviderId,
  providerName: Schema.String,
  method: ModelProviderLoginMethod,
  prompt: Schema.NullOr(AgentAccountLoginPrompt),
  instructions: Schema.NullOr(Schema.String),
  deviceCode: Schema.NullOr(
    Schema.Struct({ userCode: Schema.String, verificationUri: Schema.String }),
  ),
  progress: Schema.NullOr(Schema.String),
  links: Schema.Array(Schema.Struct({ url: Schema.String, label: Schema.NullOr(Schema.String) })),
});

export type AgentAccountProviderLogin = typeof AgentAccountProviderLogin.Type;

export const AgentAccountLogin = Schema.Struct({
  agentAccountId: UUID,
  status: Schema.Literals(["waiting", "completed", "failed", "cancelled"]),
  url: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
  provider: Schema.NullOr(AgentAccountProviderLogin),
});

export type AgentAccountLogin = typeof AgentAccountLogin.Type;

export const AgentAccountProvider = Schema.Struct({
  id: ModelProviderId,
  name: Schema.String,
  oauth: Schema.Boolean,
  oauthLabel: Schema.NullOr(Schema.String),
  apiKey: Schema.Boolean,
  configured: Schema.Boolean,
  authType: Schema.NullOr(ModelProviderLoginMethod),
  source: Schema.NullOr(Schema.String),
  signedIn: Schema.Boolean,
});

export type AgentAccountProvider = typeof AgentAccountProvider.Type;

export const AgentAccountProviders = Schema.Struct({
  agentAccountId: UUID,
  providers: Schema.Array(AgentAccountProvider),
});

export type AgentAccountProviders = typeof AgentAccountProviders.Type;

export const MissionWorkspace = Schema.Struct({
  repositoryId: UUID,
  branch: Schema.NullOr(Schema.NonEmptyString),
  workspacePath: Schema.NonEmptyString,
});

export type MissionWorkspace = typeof MissionWorkspace.Type;

export const ThreadId = UUID;

// SAFETY: a thread pane without a threadId shows the Mission's primary thread, whose id is the Mission id.
export const MissionPane = Schema.Struct({
  id: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
  kind: Schema.Literals(["thread", "terminal", "changes", "pull-request"]),
  repositoryId: Schema.NullOr(UUID),
  sessionId: Schema.NullOr(UUID),
  threadId: Schema.optional(ThreadId),
});

export type MissionPane = typeof MissionPane.Type;

export function paneThreadId(pane: MissionPane, missionId: string): string {
  return pane.threadId ?? missionId;
}

export const MissionPaneGroup = Schema.Struct({
  id: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
  tabIds: Schema.Array(Schema.NonEmptyString.check(Schema.isMaxLength(64))).check(
    Schema.isMaxLength(32),
  ),
  activeTabId: Schema.NullOr(Schema.NonEmptyString.check(Schema.isMaxLength(64))),
});

export type MissionPaneGroup = typeof MissionPaneGroup.Type;

export const MissionSplit = Schema.Struct({
  id: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
  orientation: Schema.Literals(["horizontal", "vertical"]),
  first: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
  second: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
  ratio: Schema.Number.check(Schema.isBetween({ minimum: 10, maximum: 90 })),
});

export type MissionSplit = typeof MissionSplit.Type;

export const MissionLayout = Schema.Struct({
  rootId: Schema.NullOr(Schema.NonEmptyString.check(Schema.isMaxLength(64))),
  panes: Schema.Array(MissionPane).check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  groups: Schema.Array(MissionPaneGroup).check(Schema.isMaxLength(32)),
  splits: Schema.Array(MissionSplit).check(Schema.isMaxLength(31)),
}).check(
  Schema.makeFilter(
    (layout) => {
      const nodes = new Set([...layout.groups, ...layout.splits].map((node) => node.id));
      const tabs = new Set(layout.panes.map((pane) => pane.id));
      const grouped = layout.groups.flatMap((group) => group.tabIds);

      if (nodes.size !== layout.groups.length + layout.splits.length) return false;
      if (tabs.size !== layout.panes.length || new Set(grouped).size !== grouped.length)
        return false;

      if (grouped.some((id) => !tabs.has(id))) return false;
      if (
        layout.groups.some(
          (group) => group.activeTabId !== null && !group.tabIds.includes(group.activeTabId),
        )
      )
        return false;

      const threads = layout.panes.flatMap((pane) =>
        pane.kind === "thread" ? [pane.threadId ?? null] : [],
      );

      if (new Set(threads).size !== threads.length) return false;
      const sessions = layout.panes.flatMap((pane) => (pane.sessionId ? [pane.sessionId] : []));

      if (new Set(sessions).size !== sessions.length) return false;
      const changes = layout.panes.flatMap((pane) =>
        pane.kind === "changes" && pane.repositoryId ? [pane.repositoryId] : [],
      );

      if (new Set(changes).size !== changes.length) return false;
      if (
        layout.panes.some(
          (pane) =>
            (pane.kind === "thread" && (pane.repositoryId !== null || pane.sessionId !== null)) ||
            (pane.kind !== "thread" && pane.threadId !== undefined) ||
            (pane.kind !== "terminal" && pane.sessionId !== null) ||
            (pane.sessionId !== null && pane.repositoryId === null),
        )
      )
        return false;

      const visited = new Set<string>();
      const splits = new Map(layout.splits.map((split) => [split.id, split]));
      const visit = (id: string): boolean => {
        const split = splits.get(id);

        if (!nodes.has(id) || visited.has(id)) return false;
        visited.add(id);

        return !split || (visit(split.first) && visit(split.second));
      };

      return (
        (layout.rootId === null || visit(layout.rootId)) &&
        layout.splits.every((split) => visited.has(split.id))
      );
    },
    {
      message: "Expected a valid Mission pane tree with unique Session and thread identities",
    },
  ),
);

export type MissionLayout = typeof MissionLayout.Type;

export const defaultMissionLayout: MissionLayout = {
  rootId: "thread",
  panes: [{ id: "thread", kind: "thread", repositoryId: null, sessionId: null }],
  groups: [{ id: "thread", tabIds: ["thread"], activeTabId: "thread" }],
  splits: [],
};

export const Mission = Schema.Struct({
  id: MissionId,
  // SAFETY: null marks a Mission started outside any Project; it has no Repositories, so it never gets workspaces.
  projectId: Schema.NullOr(ProjectId),
  harnessId: Schema.NullOr(HarnessId),
  agentAccountId: Schema.NullOr(UUID),
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  // SAFETY: Auto resolves to a concrete EffortLevel (or engine default) at run time via a classifier model; it sits beside effort so the stored level stays a real EffortLevel and the CHECK constraints never change. Absent decodes as false.
  effortAuto: Schema.optional(Schema.Boolean),
  approvalMode: ApprovalMode,
  name: Schema.NonEmptyString,
  mode: Schema.Literals(["worktree", "checkout"]),
  workspaces: Schema.Array(MissionWorkspace),
  layout: MissionLayout,
  lastActivityAt: Schema.String,
  lastReadAt: Schema.NullOr(Schema.String),
  archivedAt: Schema.NullOr(Schema.String),
  // SAFETY: the Mission whose agent started this one with create_mission; null for a Mission the user started, or once its parent is deleted.
  parentMissionId: Schema.NullOr(MissionId),
});

export type Mission = typeof Mission.Type;

export const defaultMissionName = "New mission";

// SAFETY: null means the thread was never named; the UI then numbers it. Generated names only fill a null name, so a user's rename is never overwritten.
export const ThreadName = Schema.NonEmptyString.check(
  Schema.isPattern(/\S/),
  Schema.isMaxLength(100),
);

export const Thread = Schema.Struct({
  id: ThreadId,
  missionId: MissionId,
  name: Schema.NullOr(ThreadName),
  createdAt: Schema.String,
  lastActivityAt: Schema.String,
  lastReadAt: Schema.NullOr(Schema.String),
});

export type Thread = typeof Thread.Type;

export function isThreadUnread(read: Pick<Thread, "lastActivityAt" | "lastReadAt">): boolean {
  return read.lastReadAt === null || read.lastReadAt < read.lastActivityAt;
}

export function isMissionUnread(
  mission: Pick<Mission, "id" | "lastActivityAt" | "lastReadAt">,
  threads: ReadonlyArray<Pick<Thread, "missionId" | "lastActivityAt" | "lastReadAt">>,
): boolean {
  const owned = threads.filter((thread) => thread.missionId === mission.id);

  return owned.length === 0 ? isThreadUnread(mission) : owned.some(isThreadUnread);
}

export const PullRequestCheck = Schema.Struct({
  name: Schema.String,
  state: Schema.Literals(["pending", "success", "failure", "skipped"]),
  url: Schema.NullOr(Schema.String),
});

export type PullRequestCheck = typeof PullRequestCheck.Type;

export const GitHubBranch = Schema.Struct({ repository: Schema.String, branch: Schema.String });

export type GitHubBranch = typeof GitHubBranch.Type;

export const PullRequestMergeMethod = Schema.Literals(["squash", "merge", "rebase"]);

export type PullRequestMergeMethod = typeof PullRequestMergeMethod.Type;

export const PullRequest = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["open", "draft", "merged", "closed"]),
  baseRepository: Schema.NullOr(Schema.String),
  baseBranch: Schema.String,
  headBranch: Schema.String,
  headCommit: Schema.String,
  mergeable: Schema.Literals(["mergeable", "conflicting", "unknown"]),
  mergeState: Schema.Literals([
    "clean",
    "blocked",
    "behind",
    "unstable",
    "dirty",
    "draft",
    "unknown",
  ]),
  mergeMethods: Schema.Array(PullRequestMergeMethod),
  additions: Schema.Int,
  deletions: Schema.Int,
  changedFiles: Schema.Int,
  checks: Schema.Array(PullRequestCheck),
});

export type PullRequest = typeof PullRequest.Type;

export const WorkspacePullRequest = Schema.Struct({
  repositoryId: UUID,
  provider: Schema.NullOr(ForgeProvider),
  branch: Schema.NullOr(Schema.NonEmptyString),
  changed: Schema.Boolean,
  result: Schema.Union([
    Schema.Struct({ status: Schema.Literal("found"), pullRequest: PullRequest }),
    Schema.Struct({
      status: Schema.Literal("none"),
      head: GitHubBranch,
      base: Schema.NullOr(GitHubBranch),
    }),
    Schema.Struct({ status: Schema.Literals(["detached", "not-github"]) }),
    Schema.Struct({
      status: Schema.Literal("unavailable"),
      reason: Schema.Literals(["missing-cli", "sign-in", "failed"]),
      message: Schema.String,
    }),
  ]),
});

export type WorkspacePullRequest = typeof WorkspacePullRequest.Type;

export const ForgeItemRelation = Schema.Literals(["review-requested", "assigned", "authored"]);

export type ForgeItemRelation = typeof ForgeItemRelation.Type;

export const ForgeItem = Schema.Struct({
  kind: Schema.Literals(["pull-request", "issue"]),
  provider: ForgeProvider,
  hostname: ForgeHostname,
  repository: Schema.String,
  projectId: Schema.NullOr(ProjectId),
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  author: Schema.NullOr(Schema.String),
  draft: Schema.Boolean,
  labels: Schema.Array(Schema.Struct({ name: Schema.String, color: Schema.String })),
  comments: Schema.Int,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  relations: Schema.Array(ForgeItemRelation),
  branch: Schema.NullOr(Schema.String),
  checks: Schema.NullOr(Schema.Literals(["pending", "success", "failure"])),
  review: Schema.NullOr(Schema.Literals(["approved", "changes-requested", "review-required"])),
});

export type ForgeItem = typeof ForgeItem.Type;

export const ForgeItems = Schema.Struct({
  repositories: Schema.Int,
  items: Schema.Array(ForgeItem),
  problems: Schema.Array(
    Schema.Struct({
      hostname: ForgeHostname,
      reason: Schema.Literals(["missing-cli", "sign-in", "failed"]),
      message: Schema.String,
    }),
  ),
});

export type ForgeItems = typeof ForgeItems.Type;

export const ChangedFile = Schema.Struct({
  path: Schema.NonEmptyString,
  originalPath: Schema.NullOr(Schema.NonEmptyString),
  status: Schema.Literals([
    "added",
    "modified",
    "deleted",
    "renamed",
    "copied",
    "untracked",
    "conflicted",
  ]),
  staged: Schema.Boolean,
});

export type ChangedFile = typeof ChangedFile.Type;

export const WorkspaceBranch = Schema.Struct({
  name: Schema.NullOr(Schema.NonEmptyString),
  upstream: Schema.NullOr(Schema.NonEmptyString),
  publishRemote: Schema.NullOr(Schema.NonEmptyString),
  ahead: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  behind: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  lastCommit: Schema.NullOr(
    Schema.Struct({ hash: Schema.NonEmptyString, subject: Schema.String, message: Schema.String }),
  ),
});

export type WorkspaceBranch = typeof WorkspaceBranch.Type;

export const WorkspaceGitAction = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["stage", "unstage", "discard"]),
    paths: Schema.Array(Schema.NonEmptyString).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(10_000),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("commit"),
    message: Schema.String.check(Schema.isMaxLength(65_536)),
    amend: Schema.Boolean,
    push: Schema.Boolean,
  }),
  Schema.Struct({ kind: Schema.Literals(["push", "pull", "fetch"]) }),
]);

export type WorkspaceGitAction = typeof WorkspaceGitAction.Type;

export const WorkspaceChanges = Schema.Struct({
  repositoryId: UUID,
  branch: WorkspaceBranch,
  files: Schema.Array(
    Schema.Struct({
      ...ChangedFile.fields,
      lineChanges: Schema.NullOr(
        Schema.Struct({
          additions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
          deletions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
        }),
      ),
    }),
  ),
});

export type WorkspaceChanges = typeof WorkspaceChanges.Type;

export const WorkspaceFileDiff = Schema.Struct({
  repositoryId: UUID,
  file: ChangedFile,
  original: Schema.NullOr(Schema.String),
  modified: Schema.NullOr(Schema.String),
});

export type WorkspaceFileDiff = typeof WorkspaceFileDiff.Type;

// SAFETY: who wrote or did something in a thread. A person without a personId is the person running this Chef instance; any other person carries their own id and name, so new kinds of people need no change to stored events. A bot author carries its name as it was when it wrote, so the message still reads right after the bot is renamed or deleted.
export const Author = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("person"),
    personId: Schema.NullOr(Schema.String),
    name: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ type: Schema.Literal("pi") }),
  Schema.Struct({ type: Schema.Literal("bot"), botId: BotId, name: BotName }),
]);

export type Author = typeof Author.Type;

export function sameAuthor(left: Author, right: Author): boolean {
  return Match.value(left).pipe(
    Match.discriminatorsExhaustive("type")({
      person: ({ personId }) => right.type === "person" && right.personId === personId,
      pi: () => right.type === "pi",
      bot: ({ botId }) => right.type === "bot" && right.botId === botId,
    }),
  );
}

// SAFETY: every thread item may name its author, so a message or an action (an approval, a rewind, a cancel) by anyone is stored and replayed without a new event shape. Absent means the item's implicit author: a message falls back to its role (see messageAuthor), any other item to whoever drives its run.
const ThreadIdentity = {
  missionId: MissionId,
  runId: UUID,
  sequence: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  createdAt: Schema.String,
  author: Schema.optional(Author),
};

export const ThreadStatus = Schema.Literals([
  "preparing",
  "running",
  "awaiting-approval",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
]);

export type ThreadStatus = typeof ThreadStatus.Type;

export const MissionActivity = Schema.Struct({
  missionId: MissionId,
  threadId: ThreadId,
  status: Schema.Literals(["preparing", "running", "awaiting-approval"]),
});

export type MissionActivity = typeof MissionActivity.Type;

const activityRank = { preparing: 0, running: 1, "awaiting-approval": 2 } as const;

export function missionActivityStatuses(
  activity: ReadonlyArray<MissionActivity>,
): ReadonlyMap<string, MissionActivity["status"]> {
  const statuses = new Map<string, MissionActivity["status"]>();

  for (const entry of activity) {
    const current = statuses.get(entry.missionId);

    if (current === undefined || activityRank[entry.status] > activityRank[current])
      statuses.set(entry.missionId, entry.status);
  }

  return statuses;
}

export const ActivityDay = Schema.Struct({
  date: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)),
  missions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  prompts: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  durationMs: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
  costUsd: Schema.NullOr(Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0))),
});

export type ActivityDay = typeof ActivityDay.Type;

export const ApprovalQuestion = Schema.Struct({
  question: Schema.String,
  options: Schema.Array(Schema.Struct({ label: Schema.String, description: Schema.String })),
  multiSelect: Schema.Boolean,
});

export type ApprovalQuestion = typeof ApprovalQuestion.Type;

export const ApprovalRule = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("command-prefix"),
    words: Schema.NonEmptyArray(Schema.NonEmptyString),
  }),
  Schema.Struct({ kind: Schema.Literal("command"), command: Schema.NonEmptyString }),
  Schema.Struct({ kind: Schema.Literal("file-edit") }),
]);

export type ApprovalRule = typeof ApprovalRule.Type;

const UsageAmount = Schema.NullOr(
  Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
);

export const RunUsage = Schema.Struct({
  complete: Schema.Boolean,
  costUsd: UsageAmount,
  durationMs: UsageAmount,
  apiDurationMs: UsageAmount,
  models: Schema.Array(
    Schema.Struct({
      model: Schema.String,
      costUsd: UsageAmount,
      inputTokens: UsageAmount,
      outputTokens: UsageAmount,
      cacheReadTokens: UsageAmount,
      cacheWriteTokens: UsageAmount,
    }),
  ),
});

export type RunUsage = typeof RunUsage.Type;

export const GenerationKind = Schema.Literals([
  "reply",
  "title",
  "delegation",
  "rephrase",
  "draft",
  "commit-message",
  "cook-assistant",
]);

export type GenerationKind = typeof GenerationKind.Type;

const Cost = Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0));
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const Spending = Schema.Struct({
  costUsd: Cost,
  since: Schema.NullOr(Schema.String),
  generations: Schema.Array(Schema.Struct({ kind: GenerationKind, costUsd: Cost, count: Count })),
  missions: Schema.Struct({
    count: Count,
    priciest: Schema.NullOr(
      Schema.Struct({ missionId: MissionId, name: Schema.String, costUsd: Cost }),
    ),
  }),
  models: Schema.Array(Schema.Struct({ model: Schema.String, costUsd: Cost })),
  tokens: Schema.Struct({
    inputTokens: Count,
    outputTokens: Count,
    cacheReadTokens: Count,
    cacheWriteTokens: Count,
  }),
});

export type Spending = typeof Spending.Type;

export const ToolOperation = Schema.Struct({
  command: Schema.optional(Schema.String.check(Schema.isMaxLength(1024))),
  path: Schema.optional(Schema.String.check(Schema.isMaxLength(1024))),
  pattern: Schema.optional(Schema.String.check(Schema.isMaxLength(512))),
});

export type ToolOperation = typeof ToolOperation.Type;

export const ToolActivity = Schema.Struct({
  callId: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
  toolName: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
  status: Schema.Literals(["pending", "running", "completed", "failed"]),
  operation: ToolOperation,
});

export type ToolActivity = typeof ToolActivity.Type;

export const attachmentByteLimit = 20 * 1024 * 1024;
export const attachmentCountLimit = 10;

export const MessageAttachment = Schema.Struct({
  id: UUID,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(255)),
  mediaType: Schema.NonEmptyString.check(Schema.isMaxLength(255)),
  size: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: attachmentByteLimit })),
});

export type MessageAttachment = typeof MessageAttachment.Type;

export const MessageImage = Schema.Struct({
  source: Schema.NonEmptyString.check(Schema.isMaxLength(4096)),
  attachment: MessageAttachment,
});

export type MessageImage = typeof MessageImage.Type;

export const FileReference = Schema.Struct({
  repositoryId: UUID,
  path: Schema.NonEmptyString.check(Schema.isMaxLength(1024)),
});

export type FileReference = typeof FileReference.Type;

export const WorkspaceEntry = Schema.Struct({
  ...FileReference.fields,
  kind: Schema.Literals(["file", "folder"]),
});

export type WorkspaceEntry = typeof WorkspaceEntry.Type;

export const SkillName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/),
  Schema.isMaxLength(128),
);

export const skillDescriptionLimit = 1024;

export const Skill = Schema.Struct({
  name: SkillName,
  description: Schema.String.check(Schema.isMaxLength(skillDescriptionLimit)),
});

export type Skill = typeof Skill.Type;

export const SkillDescription = Skill.fields.description;

export const skillContentLimit = 60_000;

export const SkillContent = Schema.String.check(Schema.isMaxLength(skillContentLimit));

export const SkillSource = Schema.Union([
  Schema.Struct({ type: Schema.Literal("chef") }),
  Schema.Struct({ type: Schema.Literal("local") }),
  Schema.Struct({ type: Schema.Literal("skills.sh"), origin: Schema.String }),
]);

export type SkillSource = typeof SkillSource.Type;

export const InstalledSkill = Schema.Struct({
  ...Skill.fields,
  source: SkillSource,
  directory: Schema.String,
});

export type InstalledSkill = typeof InstalledSkill.Type;

export const SkillCatalog = Schema.Struct({
  directory: Schema.String,
  skills: Schema.Array(InstalledSkill),
  skillsCli: Schema.Literals(["available", "missing"]),
});

export type SkillCatalog = typeof SkillCatalog.Type;

export const SkillDocument = Schema.Struct({
  name: SkillName,
  description: SkillDescription,
  content: SkillContent,
});

export type SkillDocument = typeof SkillDocument.Type;

export const SkillsSource = Schema.String.check(
  Schema.isPattern(/^[^-\s]\S*$/),
  Schema.isMaxLength(2048),
);

export const PiExtensionEntry = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  enabled: Schema.Boolean,
});

export type PiExtensionEntry = typeof PiExtensionEntry.Type;

export const PiExtensionCatalog = Schema.Struct({
  directory: Schema.String,
  extensions: Schema.Array(PiExtensionEntry),
});

export type PiExtensionCatalog = typeof PiExtensionCatalog.Type;

export const replyExcerptLimit = 600;

export const MentionTarget = Schema.Union([
  Schema.Struct({ type: Schema.Literal("repository"), repositoryId: UUID }),
  Schema.Struct({ type: Schema.Literal("file"), ...FileReference.fields }),
  Schema.Struct({ type: Schema.Literal("folder"), ...FileReference.fields }),
  Schema.Struct({ type: Schema.Literal("skill"), name: SkillName }),
  Schema.Struct({ type: Schema.Literal("mission"), missionId: MissionId }),
  Schema.Struct({
    type: Schema.Literal("message"),
    messageId: UUID,
    role: Schema.Literals(["user", "assistant"]),
    excerpt: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(replyExcerptLimit + 1)),
  }),
  Schema.Struct({ type: Schema.Literal("attachment"), attachmentId: UUID }),
  Schema.Struct({ type: Schema.Literal("bot"), botId: BotId }),
  Schema.Struct({ type: Schema.Literal("pi") }),
]);

export type MentionTarget = typeof MentionTarget.Type;

function mentionedBotIds(mentions: ReadonlyArray<{ target: MentionTarget }>): string[] {
  return [
    ...new Set(mentions.flatMap(({ target }) => (target.type === "bot" ? [target.botId] : []))),
  ];
}

export function addressedAgents(context: {
  readonly mentions: ReadonlyArray<{ target: MentionTarget }>;
  readonly recipients?: ReadonlyArray<Recipient>;
}): { pi: boolean; botIds: string[] } {
  const botIds = new Set(mentionedBotIds(context.mentions));
  let pi = context.mentions.some(({ target }) => target.type === "pi");

  for (const recipient of context.recipients ?? [])
    if (recipient.type === "pi") pi = true;
    else botIds.add(recipient.botId);

  return { pi: pi || botIds.size === 0, botIds: [...botIds] };
}

export function mentionedRepositoryId(target: MentionTarget): string | null {
  return target.type === "repository" || target.type === "file" || target.type === "folder"
    ? target.repositoryId
    : null;
}

export const PromptMention = Schema.Struct({
  start: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  end: Schema.Int.check(Schema.isGreaterThan(0)),
  target: MentionTarget,
});

export type PromptMention = typeof PromptMention.Type;

export const mentionCountLimit = 50;

export const Recipient = Schema.Union([
  Schema.Struct({ type: Schema.Literal("pi") }),
  Schema.Struct({ type: Schema.Literal("bot"), botId: BotId }),
]);

export type Recipient = typeof Recipient.Type;

export const recipientLimit = 16;

export const MessageContext = Schema.Struct({
  mentions: Schema.Array(PromptMention).check(Schema.isMaxLength(mentionCountLimit)),
  attachments: Schema.Array(MessageAttachment).check(Schema.isMaxLength(attachmentCountLimit)),
  recipients: Schema.optional(Schema.Array(Recipient).check(Schema.isMaxLength(recipientLimit))),
});

export type MessageContext = typeof MessageContext.Type;

export function messageContext(
  requested: Pick<MessageContext, "mentions" | "recipients">,
  attachments: MessageContext["attachments"],
): MessageContext {
  const context = { mentions: requested.mentions, attachments };

  return requested.recipients?.length ? { ...context, recipients: requested.recipients } : context;
}

export const QueuedPrompt = Schema.Struct({
  id: UUID,
  prompt: Schema.String,
  context: MessageContext,
});

export type QueuedPrompt = typeof QueuedPrompt.Type;

export const PromptQueue = Schema.Struct({
  missionId: MissionId,
  threadId: ThreadId,
  paused: Schema.Boolean,
  prompts: Schema.Array(QueuedPrompt),
});

export type PromptQueue = typeof PromptQueue.Type;

export const DraftId = UUID;

export const draftTitleLimit = 120;

export const draftBodyLimit = 16384;

export const Draft = Schema.Struct({
  id: DraftId,
  projectId: ProjectId,
  title: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(draftTitleLimit)),
  body: Schema.String.check(Schema.isMaxLength(draftBodyLimit)),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  launchedMissionId: Schema.NullOr(MissionId),
  launchedAt: Schema.NullOr(Schema.String),
});

export type Draft = typeof Draft.Type;

const DraftAssistJob = {
  draftId: DraftId,
  requestId: UUID,
  instruction: Schema.String,
  selection: Schema.NullOr(Draft.fields.body),
};

export const DraftAssist = Schema.Union([
  Schema.Struct({ status: Schema.Literal("working"), ...DraftAssistJob }),
  Schema.Struct({
    status: Schema.Literal("applied"),
    ...DraftAssistJob,
    previous: Schema.Struct({ title: Draft.fields.title, body: Draft.fields.body }),
    retitled: Schema.Boolean,
  }),
  Schema.Struct({ status: Schema.Literal("failed"), ...DraftAssistJob, message: Schema.String }),
]);

export type DraftAssist = typeof DraftAssist.Type;

export const defaultDraftTitle = "Untitled draft";

export const botTitleLimit = 120;

export const botDescriptionLimit = 1024;

export const botInstructionsLimit = 16384;

export const BotImage = ProjectImage;

export const BotAvailability = Schema.Union([
  Schema.Struct({ type: Schema.Literal("everywhere") }),
  Schema.Struct({ type: Schema.Literal("outside-projects") }),
  Schema.Struct({ type: Schema.Literal("selected-projects"), projectIds: Schema.Array(ProjectId) }),
]);

export type BotAvailability = typeof BotAvailability.Type;

export const BotSkills = Schema.Union([
  Schema.Struct({ type: Schema.Literal("all") }),
  Schema.Struct({ type: Schema.Literal("none") }),
  Schema.Struct({
    type: Schema.Literal("selected"),
    names: Schema.Array(SkillName).check(Schema.isMaxLength(256)),
  }),
]);

export type BotSkills = typeof BotSkills.Type;

export const allSkills: BotSkills = { type: "all" };

export function botUsesSkill(skills: BotSkills, name: string): boolean {
  return Match.value(skills).pipe(
    Match.discriminatorsExhaustive("type")({
      all: () => true,
      none: () => false,
      selected: ({ names }) => names.includes(name),
    }),
  );
}

export const McpServerName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9_-]+$/),
  Schema.isMaxLength(64),
);

export type McpServerName = typeof McpServerName.Type;

export const McpExposure = Schema.Literals(["codemode", "deferred", "direct", "hidden"]);

export type McpExposure = typeof McpExposure.Type;

export const McpVariableName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/),
  Schema.isMaxLength(128),
);

export const McpHeaderName = Schema.String.check(
  Schema.isPattern(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/),
  Schema.isMaxLength(128),
);

export const McpServerUrl = Schema.String.check(
  Schema.isPattern(/^https?:\/\/\S+$/),
  Schema.isMaxLength(2048),
);

export const mcpDescriptionLimit = 512;

const McpText = Schema.String.check(Schema.isMaxLength(4096));

export const McpStdioTransport = Schema.Struct({
  type: Schema.Literal("stdio"),
  command: McpText.check(Schema.isPattern(/\S/)),
  args: Schema.Array(McpText).check(Schema.isMaxLength(256)),
  cwd: Schema.NullOr(McpText.check(Schema.isPattern(/\S/))),
});

export const McpHttpTransport = Schema.Struct({
  type: Schema.Literal("http"),
  url: McpServerUrl,
});

export const McpServerStatus = Schema.Union([
  Schema.Struct({ type: Schema.Literal("unchecked") }),
  Schema.Struct({ type: Schema.Literal("checking") }),
  Schema.Struct({ type: Schema.Literal("connected"), tools: Schema.Array(Schema.String) }),
  Schema.Struct({ type: Schema.Literal("sign-in-required") }),
  Schema.Struct({ type: Schema.Literal("signing-in"), url: Schema.NullOr(Schema.String) }),
  Schema.Struct({ type: Schema.Literal("failed"), message: Schema.String }),
]);

export type McpServerStatus = typeof McpServerStatus.Type;

export const McpServerSettings = Schema.Struct({
  name: McpServerName,
  description: Schema.String.check(Schema.isMaxLength(mcpDescriptionLimit)),
  transport: Schema.Union([
    Schema.Struct({ ...McpStdioTransport.fields, env: Schema.Array(McpVariableName) }),
    Schema.Struct({ ...McpHttpTransport.fields, headers: Schema.Array(McpHeaderName) }),
  ]),
  enabled: Schema.Boolean,
  exposure: McpExposure,
  createdAt: Schema.String,
});

export type McpServerSettings = typeof McpServerSettings.Type;

export const McpServer = Schema.Struct({
  ...McpServerSettings.fields,
  signedIn: Schema.Boolean,
  status: McpServerStatus,
});

export type McpServer = typeof McpServer.Type;

export const Bot = Schema.Struct({
  id: BotId,
  name: BotName,
  title: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(botTitleLimit)),
  description: Schema.String.check(Schema.isMaxLength(botDescriptionLimit)),
  instructions: Schema.String.check(Schema.isMaxLength(botInstructionsLimit)),
  image: Schema.NullOr(BotImage),
  avatar: Schema.NullOr(AgentAvatarId),
  harnessId: AgentHarnessId,
  agentAccountId: Schema.NullOr(UUID),
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  approvalMode: BotApprovalMode,
  skills: BotSkills,
  mcpServers: Schema.Array(McpServerName),
  availability: BotAvailability,
  position: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  createdAt: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
});

export type Bot = typeof Bot.Type;

export function botAvailableIn(
  bot: Pick<Bot, "availability" | "archivedAt">,
  projectId: string | null,
): boolean {
  if (bot.archivedAt !== null) return false;

  return Match.value(bot.availability).pipe(
    Match.discriminatorsExhaustive("type")({
      everywhere: () => true,
      "outside-projects": () => projectId === null,
      "selected-projects": ({ projectIds }) => projectId !== null && projectIds.includes(projectId),
    }),
  );
}

export const CookSheet = Bot.mapFields(Struct.omit(["id", "position", "createdAt", "archivedAt"]));

export type CookSheet = typeof CookSheet.Type;

export const cookAssistantQuestionLimit = 8;

export const cookTranscriptMessageLimit = 24;

export const cookTranscriptTextLimit = 4000;

export const CookTranscriptMessage = Schema.Struct({
  role: Schema.Literals(["user", "assistant"]),
  text: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(cookTranscriptTextLimit)),
});

export type CookTranscriptMessage = typeof CookTranscriptMessage.Type;

export const CookAssistantTurn = Schema.Union([
  Schema.Struct({ type: Schema.Literal("question"), question: Schema.String }),
  Schema.Struct({ type: Schema.Literal("sheet"), sheet: CookSheet }),
  Schema.Struct({ type: Schema.Literal("disabled"), message: Schema.String }),
]);

export type CookAssistantTurn = typeof CookAssistantTurn.Type;

export const AgentReference = Schema.Struct({ botId: Schema.NullOr(BotId), name: BotName });

export type AgentReference = typeof AgentReference.Type;

// SAFETY: a child run is a delegated mission when its kind is absent, a mentioned agent's public reply, or an agent consulting another one, which the chat folds away as an internal discussion.
export const ChildRunKind = Schema.Literals(["delegation", "reply", "consult"]);

export type ChildRunKind = typeof ChildRunKind.Type;

export function messageAuthor(event: {
  readonly role: "user" | "assistant";
  readonly author?: Author;
}): Author {
  return (
    event.author ??
    (event.role === "user" ? { type: "person", personId: null, name: null } : { type: "pi" })
  );
}

export const ThreadEvent = Schema.Union([
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("tool-activity"),
    ...ToolActivity.fields,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("run-usage"),
    phase: Schema.Literals(["metadata", "response", "delegation"]),
    sessionId: Schema.NullOr(Schema.String),
    report: Schema.NullOr(RunUsage),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("message-start"),
    messageId: UUID,
    role: Schema.Literals(["user", "assistant"]),
    context: Schema.optional(MessageContext),
    sent: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("message-delta"),
    messageId: UUID,
    text: Schema.String,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("thinking-delta"),
    text: Schema.String,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("message-end"),
    messageId: UUID,
    images: Schema.optional(
      Schema.Array(MessageImage).check(Schema.isMaxLength(attachmentCountLimit)),
    ),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("run-status"),
    status: ThreadStatus,
    message: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("effort-changed"),
    effort: EffortLevel,
    previous: Schema.NullOr(EffortLevel),
    reason: EffortChangeReason,
    note: Schema.optional(Schema.String.check(Schema.isMaxLength(effortNoteLimit))),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("notice"),
    level: Schema.Literals(["info", "warning", "error"]),
    text: Schema.String,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("approval-requested"),
    approvalId: Schema.String,
    toolName: Schema.String,
    callId: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(256))),
    input: Schema.String,
    questions: Schema.optional(Schema.Array(ApprovalQuestion)),
    alwaysAllow: Schema.optional(Schema.Struct({ label: Schema.NonEmptyString })),
    // SAFETY: why Chef held this action for the developer even in auto mode or under a remembered rule.
    reason: Schema.optional(Schema.NonEmptyString),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("approval-resolved"),
    approvalId: Schema.String,
    decision: Schema.Literals(["allow", "deny", "withdrawn"]),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("run-started"),
    parentRunId: UUID,
    mission: Schema.String,
    tools: Schema.Array(Schema.String),
    kind: Schema.optional(ChildRunKind),
    agent: Schema.optional(AgentReference),
    requestedBy: Schema.optional(AgentReference),
    requesterRunId: Schema.optional(UUID),
    // SAFETY: the requester's ask_agent tool call this consult answers, so the chain of thought shows the exchange in that step.
    requesterCallId: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(256))),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("interface-started"),
    callId: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
    title: Schema.optional(Schema.String.check(Schema.isMaxLength(interfaceTitleLimit))),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("interface-delta"),
    callId: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
    text: Schema.String,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("interface"),
    interfaceId: UUID,
    // SAFETY: names the streamed draft this validated program replaces; absent when nothing streamed.
    callId: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(256))),
    title: Schema.NonEmptyString.check(Schema.isMaxLength(interfaceTitleLimit)),
    program: Schema.NonEmptyString.check(Schema.isMaxLength(interfaceProgramLimit)),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("interface-withdrawn"),
    callId: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
  }),
  // SAFETY: an agent of this thread started another Mission with create_mission; the thread links to it.
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("mission-started"),
    startedMissionId: MissionId,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("thread-rewound"),
    runIds: Schema.Array(UUID).check(Schema.isMinLength(1)),
  }),
]);

export type ThreadEvent = typeof ThreadEvent.Type;

export function withoutRewoundRuns(events: ReadonlyArray<ThreadEvent>): ReadonlyArray<ThreadEvent> {
  const rewound = new Set(
    events.flatMap((event) => (event.type === "thread-rewound" ? event.runIds : [])),
  );

  return rewound.size === 0
    ? events
    : events.filter((event) => event.type !== "thread-rewound" && !rewound.has(event.runId));
}

export const TerminalSession = Schema.Struct({
  id: UUID,
  missionId: MissionId,
  repositoryId: Schema.optional(Schema.NullOr(UUID)),
  kind: Schema.Literal("terminal"),
  executionId: UUID,
  status: Schema.Literals(["running", "exited", "interrupted"]),
  exitCode: Schema.NullOr(Schema.Int),
  failure: Schema.optional(Schema.String),
});

export type TerminalSession = typeof TerminalSession.Type;

export const DiffSession = Schema.Struct({
  id: UUID,
  missionId: MissionId,
  repositoryId: UUID,
  kind: Schema.Literal("diff"),
  file: Schema.NullOr(Schema.Struct({ path: Schema.NonEmptyString, staged: Schema.Boolean })),
});

export type DiffSession = typeof DiffSession.Type;

export const Session = Schema.Union([TerminalSession, DiffSession]);

export type Session = typeof Session.Type;

const TerminalEventIdentity = {
  sessionId: UUID,
  executionId: UUID,
  sequence: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
};

export const TerminalEvent = Schema.Union([
  Schema.Struct({
    ...TerminalEventIdentity,
    type: Schema.Literal("data"),
    data: Schema.String.check(Schema.isMaxLength(16384)),
  }),
  Schema.Struct({
    ...TerminalEventIdentity,
    type: Schema.Literal("exit"),
    status: Schema.Literals(["exited", "interrupted"]),
    exitCode: Schema.NullOr(Schema.Int),
  }),
]);

export type TerminalEvent = typeof TerminalEvent.Type;

function folderName(input: string, fallback: string): string {
  const name = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 64)
    .replace(/[-._]+$/, "");

  return name || fallback;
}

export function projectFolderName(projectName: string): string {
  return folderName(projectName, "project");
}

export function worktreeFolderName(repositoryName: string): string {
  return folderName(repositoryName, "repository");
}

export function cloneFolderName(url: string): string {
  const last =
    url
      .split(/[/\\:]/)
      .filter(Boolean)
      .at(-1) ?? "";

  return folderName(last.replace(/\.git$/i, ""), "repository");
}

export function remoteKey(url: string): string {
  return url
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^[^@/]+@/, "")
    .replace(/^([^/:]+):(?!\d+\/)/, "$1/")
    .replace(/\.git\/?$/i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export const LocalTool = Schema.Struct({
  id: Schema.Literals(["git", "gh", "glab", "tea", "fj"]),
  category: Schema.Literals(["git", "forge"]),
  status: Schema.Literals(["installed", "missing", "error"]),
  version: Schema.NullOr(Schema.String),
});

export type LocalTool = typeof LocalTool.Type;

export const ForgeRepository = Schema.Struct({
  fullName: Schema.String,
  name: Schema.String,
  url: Schema.String,
  owner: Schema.String,
  avatarUrl: Schema.NullOr(Schema.String),
});

export type ForgeRepository = typeof ForgeRepository.Type;
