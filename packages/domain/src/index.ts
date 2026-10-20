import { Schema } from "effect";

export const Machine = Schema.Struct({ id: Schema.String });

export type Machine = typeof Machine.Type;

export const ProjectId = Schema.UUID;
export const ProjectName = Schema.String.pipe(Schema.pattern(/\S/));
export const ForgeProvider = Schema.Literal("github", "gitlab", "gitea", "forgejo");

export type ForgeProvider = typeof ForgeProvider.Type;

export const ForgeHostname = Schema.String.pipe(
  Schema.pattern(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/),
  Schema.maxLength(253),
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
  cli: Schema.Literal("installed", "missing", "unavailable"),
  signIns: Schema.Array(ForgeSignIn),
});

export type ForgeStatus = typeof ForgeStatus.Type;

export const Repository = Schema.Struct({
  id: Schema.UUID,
  name: Schema.String,
  repositoryPath: Schema.String,
  remoteUrl: Schema.NullOr(Schema.String),
  provider: Schema.NullOr(ForgeProvider),
  owner: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
  baseBranch: Schema.NullOr(Schema.String),
});

export type Repository = typeof Repository.Type;

export const RepositoryLocation = Repository.pipe(
  Schema.omit("id", "baseBranch"),
  Schema.extend(Schema.Struct({ gitDirectory: Schema.String })),
);

export type RepositoryLocation = typeof RepositoryLocation.Type;

export const projectImageByteLimit = 192 * 1024;

export const ProjectImage = Schema.String.pipe(
  Schema.pattern(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
  Schema.maxLength(Math.ceil((projectImageByteLimit * 4) / 3) + 32),
);

export const Project = Schema.Struct({
  id: ProjectId,
  name: Schema.String,
  image: Schema.NullOr(ProjectImage),
  archivedAt: Schema.NullOr(Schema.String),
  repositories: Schema.Array(Repository),
});

export type Project = typeof Project.Type;

export const ThreadId = Schema.UUID;

export const HarnessId = Schema.Literal("claude", "codex", "opencode", "amp");

export type HarnessId = typeof HarnessId.Type;

export const AgentHarnessId = Schema.Literal("claude", "codex");

export type AgentHarnessId = typeof AgentHarnessId.Type;

export const AgentAccountName = Schema.String.pipe(Schema.pattern(/\S/), Schema.maxLength(64));

export type AgentAccountName = typeof AgentAccountName.Type;

export const AgentAccount = Schema.Struct({
  id: Schema.UUID,
  harnessId: AgentHarnessId,
  name: AgentAccountName,
  enabled: Schema.Boolean,
  configDirectory: Schema.NullOr(Schema.String),
});

export type AgentAccount = typeof AgentAccount.Type;

export const ModelId = Schema.String.pipe(Schema.pattern(/^\S+$/), Schema.maxLength(256));

export type ModelId = typeof ModelId.Type;

export const AutoCompactWindow = Schema.Int.pipe(Schema.between(100_000, 1_000_000));

export const EffortLevel = Schema.Literal("low", "medium", "high", "xhigh", "max");

export type EffortLevel = typeof EffortLevel.Type;

export const ApprovalMode = Schema.Literal("ask", "auto");

export type ApprovalMode = typeof ApprovalMode.Type;

export const ModelPreference = Schema.Struct({
  id: ModelId,
  name: Schema.NullOr(Schema.String.pipe(Schema.pattern(/\S/), Schema.maxLength(128))),
  custom: Schema.Boolean,
  favorite: Schema.Boolean,
  enabled: Schema.Boolean,
});

export type ModelPreference = typeof ModelPreference.Type;

export const AgentAccountSettings = Schema.Struct({
  agentAccountId: Schema.UUID,
  binaryPath: Schema.NullOr(Schema.String.pipe(Schema.pattern(/\S/), Schema.maxLength(4096))),
  launchArguments: Schema.Array(Schema.NonEmptyString.pipe(Schema.maxLength(1024))).pipe(
    Schema.maxItems(64),
  ),
  autoCompactWindow: Schema.NullOr(AutoCompactWindow),
  models: Schema.Array(ModelPreference).pipe(Schema.maxItems(256)),
  defaultModel: Schema.NullOr(ModelId),
  defaultEffort: Schema.NullOr(EffortLevel),
  titleModel: Schema.NullOr(ModelId),
});

export type AgentAccountSettings = typeof AgentAccountSettings.Type;

export const rephraseInstructionsLimit = 4000;

export const RephraseSettings = Schema.Struct({
  enabled: Schema.Boolean,
  agentAccountId: Schema.NullOr(Schema.UUID),
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  includeImages: Schema.Boolean,
  instructions: Schema.String.pipe(Schema.maxLength(rephraseInstructionsLimit)),
});

export type RephraseSettings = typeof RephraseSettings.Type;

export const defaultRephraseSettings: RephraseSettings = {
  enabled: true,
  agentAccountId: null,
  model: null,
  effort: null,
  includeImages: true,
  instructions: "",
};

export const AgentModel = Schema.Struct({
  id: ModelId,
  name: Schema.String,
  description: Schema.String,
  fastMode: Schema.Boolean,
  reasoning: Schema.Boolean,
  effortLevels: Schema.Array(EffortLevel),
});

export type AgentModel = typeof AgentModel.Type;

export const AgentAccountModels = Schema.Struct({
  agentAccountId: Schema.UUID,
  status: Schema.Literal("available", "unavailable"),
  models: Schema.Array(AgentModel),
  defaultModel: Schema.NullOr(ModelId),
  message: Schema.NullOr(Schema.String),
});

export type AgentAccountModels = typeof AgentAccountModels.Type;

export const AgentAccountStatus = Schema.Struct({
  agentAccountId: Schema.UUID,
  available: Schema.Boolean,
  authentication: Schema.Literal("ready", "required", "unknown"),
  authKind: Schema.Literal("subscription", "api-key", "other", "unknown"),
  identity: Schema.NullOr(Schema.String),
  subscriptionType: Schema.NullOr(Schema.String),
  version: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
});

export type AgentAccountStatus = typeof AgentAccountStatus.Type;

export const AgentAccountLogin = Schema.Struct({
  agentAccountId: Schema.UUID,
  status: Schema.Literal("waiting", "completed", "failed", "cancelled"),
  url: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
});

export type AgentAccountLogin = typeof AgentAccountLogin.Type;

export const AgentAccountUsage = Schema.Struct({
  agentAccountId: Schema.UUID,
  status: Schema.Literal("available", "unavailable", "not-applicable"),
  subscriptionType: Schema.NullOr(Schema.String),
  windows: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      utilization: Schema.NullOr(Schema.Number.pipe(Schema.between(0, 100))),
      resetsAt: Schema.NullOr(Schema.String),
    }),
  ),
  message: Schema.NullOr(Schema.String),
});

export type AgentAccountUsage = typeof AgentAccountUsage.Type;

export const ThreadWorkspace = Schema.Struct({
  repositoryId: Schema.UUID,
  branch: Schema.NullOr(Schema.NonEmptyString),
  workspacePath: Schema.NonEmptyString,
});

export type ThreadWorkspace = typeof ThreadWorkspace.Type;

export const ThreadPane = Schema.Struct({
  id: Schema.NonEmptyString.pipe(Schema.maxLength(64)),
  kind: Schema.Literal("chat", "terminal", "changes", "pull-request"),
  repositoryId: Schema.NullOr(Schema.UUID),
  sessionId: Schema.NullOr(Schema.UUID),
});

export type ThreadPane = typeof ThreadPane.Type;

export const ThreadPaneGroup = Schema.Struct({
  id: Schema.NonEmptyString.pipe(Schema.maxLength(64)),
  tabIds: Schema.Array(Schema.NonEmptyString.pipe(Schema.maxLength(64))).pipe(Schema.maxItems(32)),
  activeTabId: Schema.NullOr(Schema.NonEmptyString.pipe(Schema.maxLength(64))),
});

export type ThreadPaneGroup = typeof ThreadPaneGroup.Type;

export const ThreadSplit = Schema.Struct({
  id: Schema.NonEmptyString.pipe(Schema.maxLength(64)),
  orientation: Schema.Literal("horizontal", "vertical"),
  first: Schema.NonEmptyString.pipe(Schema.maxLength(64)),
  second: Schema.NonEmptyString.pipe(Schema.maxLength(64)),
  ratio: Schema.Number.pipe(Schema.between(10, 90)),
});

export type ThreadSplit = typeof ThreadSplit.Type;

export const ThreadLayout = Schema.Struct({
  rootId: Schema.NullOr(Schema.NonEmptyString.pipe(Schema.maxLength(64))),
  panes: Schema.Array(ThreadPane).pipe(Schema.minItems(1), Schema.maxItems(32)),
  groups: Schema.Array(ThreadPaneGroup).pipe(Schema.maxItems(32)),
  splits: Schema.Array(ThreadSplit).pipe(Schema.maxItems(31)),
}).pipe(
  Schema.filter(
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

      if (layout.panes.filter((pane) => pane.kind === "chat").length !== 1) return false;
      const sessions = layout.panes.flatMap((pane) => (pane.sessionId ? [pane.sessionId] : []));

      if (new Set(sessions).size !== sessions.length) return false;
      const changes = layout.panes.flatMap((pane) =>
        pane.kind === "changes" && pane.repositoryId ? [pane.repositoryId] : [],
      );

      if (new Set(changes).size !== changes.length) return false;
      if (
        layout.panes.some(
          (pane) =>
            (pane.kind === "chat" && (pane.repositoryId !== null || pane.sessionId !== null)) ||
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
    { message: () => "Expected a valid Thread pane tree with unique Session identities" },
  ),
);

export type ThreadLayout = typeof ThreadLayout.Type;

export const defaultThreadLayout: ThreadLayout = {
  rootId: "chat",
  panes: [{ id: "chat", kind: "chat", repositoryId: null, sessionId: null }],
  groups: [{ id: "chat", tabIds: ["chat"], activeTabId: "chat" }],
  splits: [],
};

export const Thread = Schema.Struct({
  id: ThreadId,
  projectId: ProjectId,
  harnessId: Schema.NullOr(HarnessId),
  agentAccountId: Schema.NullOr(Schema.UUID),
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  fastMode: Schema.Boolean,
  approvalMode: ApprovalMode,
  planMode: Schema.Boolean,
  name: Schema.NonEmptyString,
  mode: Schema.Literal("worktree", "checkout"),
  workspaces: Schema.Array(ThreadWorkspace),
  layout: ThreadLayout,
  lastActivityAt: Schema.String,
  lastReadAt: Schema.NullOr(Schema.String),
  archivedAt: Schema.NullOr(Schema.String),
});

export type Thread = typeof Thread.Type;

export const defaultThreadName = "New thread";

export function isThreadUnread(thread: Pick<Thread, "lastActivityAt" | "lastReadAt">): boolean {
  return thread.lastReadAt === null || thread.lastReadAt < thread.lastActivityAt;
}

export const PullRequestCheck = Schema.Struct({
  name: Schema.String,
  state: Schema.Literal("pending", "success", "failure", "skipped"),
  url: Schema.NullOr(Schema.String),
});

export type PullRequestCheck = typeof PullRequestCheck.Type;

export const GitHubBranch = Schema.Struct({ repository: Schema.String, branch: Schema.String });

export type GitHubBranch = typeof GitHubBranch.Type;

export const PullRequestMergeMethod = Schema.Literal("squash", "merge", "rebase");

export type PullRequestMergeMethod = typeof PullRequestMergeMethod.Type;

export const PullRequest = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  state: Schema.Literal("open", "draft", "merged", "closed"),
  baseRepository: Schema.NullOr(Schema.String),
  baseBranch: Schema.String,
  headBranch: Schema.String,
  headCommit: Schema.String,
  mergeable: Schema.Literal("mergeable", "conflicting", "unknown"),
  mergeState: Schema.Literal("clean", "blocked", "behind", "unstable", "dirty", "draft", "unknown"),
  mergeMethods: Schema.Array(PullRequestMergeMethod),
  additions: Schema.Int,
  deletions: Schema.Int,
  changedFiles: Schema.Int,
  checks: Schema.Array(PullRequestCheck),
});

export type PullRequest = typeof PullRequest.Type;

export const WorkspacePullRequest = Schema.Struct({
  repositoryId: Schema.UUID,
  branch: Schema.NullOr(Schema.NonEmptyString),
  changed: Schema.Boolean,
  result: Schema.Union(
    Schema.Struct({ status: Schema.Literal("found"), pullRequest: PullRequest }),
    Schema.Struct({
      status: Schema.Literal("none"),
      head: GitHubBranch,
      base: Schema.NullOr(GitHubBranch),
    }),
    Schema.Struct({ status: Schema.Literal("detached", "not-github") }),
    Schema.Struct({
      status: Schema.Literal("unavailable"),
      reason: Schema.Literal("missing-cli", "sign-in", "failed"),
      message: Schema.String,
    }),
  ),
});

export type WorkspacePullRequest = typeof WorkspacePullRequest.Type;

export const ForgeItemRelation = Schema.Literal("review-requested", "assigned", "authored");

export type ForgeItemRelation = typeof ForgeItemRelation.Type;

export const ForgeItem = Schema.Struct({
  kind: Schema.Literal("pull-request", "issue"),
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
  checks: Schema.NullOr(Schema.Literal("pending", "success", "failure")),
  review: Schema.NullOr(Schema.Literal("approved", "changes-requested", "review-required")),
});

export type ForgeItem = typeof ForgeItem.Type;

export const ForgeItems = Schema.Struct({
  repositories: Schema.Int,
  items: Schema.Array(ForgeItem),
  problems: Schema.Array(
    Schema.Struct({
      hostname: ForgeHostname,
      reason: Schema.Literal("missing-cli", "sign-in", "failed"),
      message: Schema.String,
    }),
  ),
});

export type ForgeItems = typeof ForgeItems.Type;

export const ChangedFile = Schema.Struct({
  path: Schema.NonEmptyString,
  originalPath: Schema.NullOr(Schema.NonEmptyString),
  status: Schema.Literal(
    "added",
    "modified",
    "deleted",
    "renamed",
    "copied",
    "untracked",
    "conflicted",
  ),
  staged: Schema.Boolean,
});

export type ChangedFile = typeof ChangedFile.Type;

export const WorkspaceBranch = Schema.Struct({
  name: Schema.NullOr(Schema.NonEmptyString),
  upstream: Schema.NullOr(Schema.NonEmptyString),
  publishRemote: Schema.NullOr(Schema.NonEmptyString),
  ahead: Schema.NonNegativeInt,
  behind: Schema.NonNegativeInt,
  lastCommit: Schema.NullOr(
    Schema.Struct({ hash: Schema.NonEmptyString, subject: Schema.String, message: Schema.String }),
  ),
});

export type WorkspaceBranch = typeof WorkspaceBranch.Type;

export const WorkspaceGitAction = Schema.Union(
  Schema.Struct({
    kind: Schema.Literal("stage", "unstage", "discard"),
    paths: Schema.Array(Schema.NonEmptyString).pipe(Schema.minItems(1), Schema.maxItems(10_000)),
  }),
  Schema.Struct({
    kind: Schema.Literal("commit"),
    message: Schema.String.pipe(Schema.maxLength(65_536)),
    amend: Schema.Boolean,
    push: Schema.Boolean,
  }),
  Schema.Struct({ kind: Schema.Literal("push", "pull", "fetch") }),
);

export type WorkspaceGitAction = typeof WorkspaceGitAction.Type;

export const WorkspaceChanges = Schema.Struct({
  repositoryId: Schema.UUID,
  branch: WorkspaceBranch,
  files: Schema.Array(
    Schema.Struct({
      ...ChangedFile.fields,
      lineChanges: Schema.NullOr(
        Schema.Struct({
          additions: Schema.NonNegativeInt,
          deletions: Schema.NonNegativeInt,
        }),
      ),
    }),
  ),
});

export type WorkspaceChanges = typeof WorkspaceChanges.Type;

export const WorkspaceFileDiff = Schema.Struct({
  repositoryId: Schema.UUID,
  file: ChangedFile,
  original: Schema.NullOr(Schema.String),
  modified: Schema.NullOr(Schema.String),
});

export type WorkspaceFileDiff = typeof WorkspaceFileDiff.Type;

const ConversationIdentity = {
  threadId: ThreadId,
  runId: Schema.UUID,
  sequence: Schema.Int.pipe(Schema.greaterThanOrEqualTo(1)),
  createdAt: Schema.String,
};

export const ConversationStatus = Schema.Literal(
  "preparing",
  "running",
  "awaiting-approval",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
);

export type ConversationStatus = typeof ConversationStatus.Type;

export const ThreadActivity = Schema.Struct({
  threadId: ThreadId,
  status: Schema.Literal("preparing", "running", "awaiting-approval"),
});

export type ThreadActivity = typeof ThreadActivity.Type;

export const ActivityDay = Schema.Struct({
  date: Schema.String.pipe(Schema.pattern(/^\d{4}-\d{2}-\d{2}$/)),
  threads: Schema.Int.pipe(Schema.nonNegative()),
  prompts: Schema.Int.pipe(Schema.nonNegative()),
  durationMs: Schema.Number.pipe(Schema.finite(), Schema.nonNegative()),
  costUsd: Schema.NullOr(Schema.Number.pipe(Schema.finite(), Schema.nonNegative())),
});

export type ActivityDay = typeof ActivityDay.Type;

export const ApprovalQuestion = Schema.Struct({
  question: Schema.String,
  options: Schema.Array(Schema.Struct({ label: Schema.String, description: Schema.String })),
  multiSelect: Schema.Boolean,
});

export type ApprovalQuestion = typeof ApprovalQuestion.Type;

export const ApprovalRule = Schema.Union(
  Schema.Struct({
    kind: Schema.Literal("command-prefix"),
    words: Schema.NonEmptyArray(Schema.NonEmptyString),
  }),
  Schema.Struct({ kind: Schema.Literal("command"), command: Schema.NonEmptyString }),
  Schema.Struct({ kind: Schema.Literal("file-edit") }),
);

export type ApprovalRule = typeof ApprovalRule.Type;

const UsageAmount = Schema.NullOr(Schema.Number.pipe(Schema.finite(), Schema.nonNegative()));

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

export const GenerationKind = Schema.Literal("reply", "title", "delegation", "rephrase");

export type GenerationKind = typeof GenerationKind.Type;

const Cost = Schema.Number.pipe(Schema.finite(), Schema.nonNegative());
const Count = Schema.Int.pipe(Schema.nonNegative());

export const Spending = Schema.Struct({
  costUsd: Cost,
  since: Schema.NullOr(Schema.String),
  generations: Schema.Array(Schema.Struct({ kind: GenerationKind, costUsd: Cost, count: Count })),
  threads: Schema.Struct({
    count: Count,
    priciest: Schema.NullOr(
      Schema.Struct({ threadId: ThreadId, name: Schema.String, costUsd: Cost }),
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
  command: Schema.optional(Schema.String.pipe(Schema.maxLength(1024))),
  path: Schema.optional(Schema.String.pipe(Schema.maxLength(1024))),
  pattern: Schema.optional(Schema.String.pipe(Schema.maxLength(512))),
});

export type ToolOperation = typeof ToolOperation.Type;

export const ToolActivity = Schema.Struct({
  callId: Schema.NonEmptyString.pipe(Schema.maxLength(256)),
  toolName: Schema.NonEmptyString.pipe(Schema.maxLength(256)),
  status: Schema.Literal("pending", "running", "completed", "failed"),
  operation: ToolOperation,
});

export type ToolActivity = typeof ToolActivity.Type;

export const attachmentByteLimit = 20 * 1024 * 1024;
export const attachmentCountLimit = 10;

export const MessageAttachment = Schema.Struct({
  id: Schema.UUID,
  name: Schema.NonEmptyString.pipe(Schema.maxLength(255)),
  mediaType: Schema.NonEmptyString.pipe(Schema.maxLength(255)),
  size: Schema.Int.pipe(Schema.between(0, attachmentByteLimit)),
});

export type MessageAttachment = typeof MessageAttachment.Type;

export const FileReference = Schema.Struct({
  repositoryId: Schema.UUID,
  path: Schema.NonEmptyString.pipe(Schema.maxLength(1024)),
});

export type FileReference = typeof FileReference.Type;

export const WorkspaceEntry = Schema.Struct({
  ...FileReference.fields,
  kind: Schema.Literal("file", "folder"),
});

export type WorkspaceEntry = typeof WorkspaceEntry.Type;

export const SkillName = Schema.String.pipe(
  Schema.pattern(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/),
  Schema.maxLength(128),
);

export const skillDescriptionLimit = 1024;

export const Skill = Schema.Struct({
  name: SkillName,
  description: Schema.String.pipe(Schema.maxLength(skillDescriptionLimit)),
  scope: Schema.Literal("user", "project"),
});

export type Skill = typeof Skill.Type;

export const SkillDescription = Skill.fields.description;

export const skillContentLimit = 60_000;

export const SkillContent = Schema.String.pipe(Schema.maxLength(skillContentLimit));

export const SkillSource = Schema.Union(
  Schema.Struct({ type: Schema.Literal("local") }),
  Schema.Struct({ type: Schema.Literal("skills.sh"), origin: Schema.String }),
);

export type SkillSource = typeof SkillSource.Type;

export const InstalledSkill = Schema.Struct({
  ...Skill.fields,
  source: SkillSource,
  directory: Schema.String,
});

export type InstalledSkill = typeof InstalledSkill.Type;

export const SkillTarget = Schema.Union(
  Schema.Struct({ type: Schema.Literal("user") }),
  Schema.Struct({
    type: Schema.Literal("repository"),
    projectId: ProjectId,
    repositoryId: Schema.UUID,
  }),
);

export type SkillTarget = typeof SkillTarget.Type;

export const SkillCatalog = Schema.Struct({
  user: Schema.Struct({ directory: Schema.String, skills: Schema.Array(InstalledSkill) }),
  repositories: Schema.Array(
    Schema.Struct({
      projectId: ProjectId,
      repositoryId: Schema.UUID,
      directory: Schema.String,
      skills: Schema.Array(InstalledSkill),
    }),
  ),
  skillsCli: Schema.Literal("available", "missing"),
});

export type SkillCatalog = typeof SkillCatalog.Type;

export const SkillDocument = Schema.Struct({
  name: SkillName,
  description: SkillDescription,
  content: SkillContent,
});

export type SkillDocument = typeof SkillDocument.Type;

export const SkillsSource = Schema.String.pipe(
  Schema.pattern(/^[^-\s]\S*$/),
  Schema.maxLength(2048),
);

export const MentionTarget = Schema.Union(
  Schema.Struct({ type: Schema.Literal("repository"), repositoryId: Schema.UUID }),
  Schema.Struct({ type: Schema.Literal("file"), ...FileReference.fields }),
  Schema.Struct({ type: Schema.Literal("folder"), ...FileReference.fields }),
  Schema.Struct({ type: Schema.Literal("skill"), name: SkillName }),
  Schema.Struct({ type: Schema.Literal("thread"), threadId: ThreadId }),
);

export type MentionTarget = typeof MentionTarget.Type;

export function mentionedRepositoryId(target: MentionTarget): string | null {
  return target.type === "skill" || target.type === "thread" ? null : target.repositoryId;
}

export const PromptMention = Schema.Struct({
  start: Schema.Int.pipe(Schema.greaterThanOrEqualTo(0)),
  end: Schema.Int.pipe(Schema.greaterThan(0)),
  target: MentionTarget,
});

export type PromptMention = typeof PromptMention.Type;

export const mentionCountLimit = 50;

export const MessageContext = Schema.Struct({
  mentions: Schema.Array(PromptMention).pipe(Schema.maxItems(mentionCountLimit)),
  attachments: Schema.Array(MessageAttachment).pipe(Schema.maxItems(attachmentCountLimit)),
});

export type MessageContext = typeof MessageContext.Type;

export const DraftId = Schema.UUID;

export const draftTitleLimit = 120;

export const draftBodyLimit = 16384;

export const Draft = Schema.Struct({
  id: DraftId,
  projectId: ProjectId,
  title: Schema.String.pipe(Schema.pattern(/\S/), Schema.maxLength(draftTitleLimit)),
  body: Schema.String.pipe(Schema.maxLength(draftBodyLimit)),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  launchedThreadId: Schema.NullOr(ThreadId),
  launchedAt: Schema.NullOr(Schema.String),
});

export type Draft = typeof Draft.Type;

export const defaultDraftTitle = "Untitled draft";

export const ConversationEvent = Schema.Union(
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("tool-activity"),
    ...ToolActivity.fields,
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("run-usage"),
    phase: Schema.Literal("metadata", "response", "delegation"),
    sessionId: Schema.NullOr(Schema.String),
    report: Schema.NullOr(RunUsage),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("message-start"),
    messageId: Schema.UUID,
    role: Schema.Literal("user", "assistant"),
    context: Schema.optional(MessageContext),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("message-delta"),
    messageId: Schema.UUID,
    text: Schema.String,
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("thinking-delta"),
    text: Schema.String,
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("message-end"),
    messageId: Schema.UUID,
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("run-status"),
    status: ConversationStatus,
    message: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("approval-requested"),
    approvalId: Schema.String,
    toolName: Schema.String,
    callId: Schema.optional(Schema.NonEmptyString.pipe(Schema.maxLength(256))),
    input: Schema.String,
    questions: Schema.optional(Schema.Array(ApprovalQuestion)),
    plan: Schema.optional(Schema.String),
    alwaysAllow: Schema.optional(Schema.Struct({ label: Schema.NonEmptyString })),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("approval-resolved"),
    approvalId: Schema.String,
    decision: Schema.Literal("allow", "deny"),
  }),
  Schema.Struct({
    ...ConversationIdentity,
    type: Schema.Literal("run-started"),
    parentRunId: Schema.UUID,
    task: Schema.String,
    tools: Schema.Array(Schema.String),
  }),
);

export type ConversationEvent = typeof ConversationEvent.Type;

export const TerminalSession = Schema.Struct({
  id: Schema.UUID,
  threadId: ThreadId,
  repositoryId: Schema.optional(Schema.NullOr(Schema.UUID)),
  kind: Schema.Literal("terminal"),
  executionId: Schema.UUID,
  status: Schema.Literal("running", "exited", "interrupted"),
  exitCode: Schema.NullOr(Schema.Int),
  failure: Schema.optional(Schema.String),
});

export type TerminalSession = typeof TerminalSession.Type;

export const DiffSession = Schema.Struct({
  id: Schema.UUID,
  threadId: ThreadId,
  repositoryId: Schema.UUID,
  kind: Schema.Literal("diff"),
  file: Schema.NullOr(Schema.Struct({ path: Schema.NonEmptyString, staged: Schema.Boolean })),
});

export type DiffSession = typeof DiffSession.Type;

export const Session = Schema.Union(TerminalSession, DiffSession);

export type Session = typeof Session.Type;

const TerminalEventIdentity = {
  sessionId: Schema.UUID,
  executionId: Schema.UUID,
  sequence: Schema.Int.pipe(Schema.greaterThanOrEqualTo(1)),
};

export const TerminalEvent = Schema.Union(
  Schema.Struct({
    ...TerminalEventIdentity,
    type: Schema.Literal("data"),
    data: Schema.String.pipe(Schema.maxLength(16384)),
  }),
  Schema.Struct({
    ...TerminalEventIdentity,
    type: Schema.Literal("exit"),
    status: Schema.Literal("exited", "interrupted"),
    exitCode: Schema.NullOr(Schema.Int),
  }),
);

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
  id: Schema.Literal("git", "gh", "glab", "tea", "fj", "codex", "claude", "opencode", "amp"),
  category: Schema.Literal("git", "forge", "harness"),
  status: Schema.Literal("installed", "missing", "error"),
  version: Schema.NullOr(Schema.String),
  latestVersion: Schema.NullOr(Schema.String),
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
