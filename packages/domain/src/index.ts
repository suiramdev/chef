import { Effect, Match, Schema, Struct } from "effect";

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

export const WorktreeSetup = Schema.Struct({
  files: Schema.Array(Schema.NonEmptyString.check(Schema.isMaxLength(1024))).check(
    Schema.isMaxLength(100),
  ),
  command: Schema.NullOr(Schema.NonEmptyString.check(Schema.isMaxLength(1024))),
});

export type WorktreeSetup = typeof WorktreeSetup.Type;

export const worktreeSetupToolName = "workspace_setup";

export function worktreeFileProblem(file: string): string | null {
  const segments = file.split(/[\\/]/).filter((segment) => segment !== "" && segment !== ".");

  if (/^([\\/]|[a-z]:)/i.test(file)) return `${file} must be relative to the repository.`;
  if (segments.length === 0 || segments.includes("..")) return `${file} leaves the repository.`;
  if (segments.some((segment) => segment.toLowerCase() === ".git"))
    return `${file} enters .git, which Chef never copies.`;

  return null;
}

export const Repository = Schema.Struct({
  id: UUID,
  name: Schema.String,
  repositoryPath: Schema.String,
  remoteUrl: Schema.NullOr(Schema.String),
  provider: Schema.NullOr(ForgeProvider),
  owner: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
  baseBranch: Schema.NullOr(Schema.String),
  worktreeSetup: Schema.optional(WorktreeSetup),
});

export type Repository = typeof Repository.Type;

export const RepositoryLocation = Repository.mapFields(
  Struct.omit(["id", "baseBranch", "worktreeSetup"]),
).pipe(Schema.fieldsAssign({ gitDirectory: Schema.String }));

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

export const nameList = (names: ReadonlyArray<string>): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;

export const avatarPresetIds = [
  "chef",
  "fox",
  "pup",
  "alien",
  "spider",
  "turtle",
  "cat",
  "moth",
  "squid",
  "imp",
  "chick",
  "rabbit",
  "snail",
  "crab",
  "whale",
  "hedgehog",
  "snake",
  "elephant",
  "bull",
  "bat",
  "dino",
  "caterpillar",
  "sheep",
  "octopus",
] as const;

export const AvatarPresetId = Schema.Literals(avatarPresetIds);

export type AvatarPresetId = typeof AvatarPresetId.Type;

export const avatarShapes = [
  "circle",
  "halfCircle",
  "triangle",
  "square",
  "diamond",
  "pentagon",
  "hexagon",
  "pill",
] as const;

export const avatarEyes = [
  "round",
  "lean",
  "wide",
  "wink",
  "odd",
  "sleepy",
  "sly",
  "angry",
] as const;

const ShapedAvatarId = Schema.TemplateLiteral([
  Schema.Literals(avatarShapes),
  "-",
  Schema.String,
  "-",
  Schema.Literals(avatarEyes),
]).check(Schema.isPattern(/^[a-zA-Z]+-[0-9a-f]{6}-[a-z]+$/));

export const avatarAccessories = [
  "none",
  "crown",
  "headphones",
  "glasses",
  "antennae",
  "orbit",
  "cap",
  "pencil",
  "bolt",
  "beret",
  "friedEgg",
  "flower",
  "sprout",
  "catEars",
  "stem",
  "scarf",
  "bearEars",
  "bow",
  "leaf",
  "flame",
] as const;

export type AvatarAccessory = (typeof avatarAccessories)[number];

export const CustomAvatarId = Schema.TemplateLiteral([
  "toque-",
  Schema.String,
  "-",
  Schema.Literals(avatarAccessories),
]).check(Schema.isPattern(/^toque-[0-9a-f]{6}-[a-zA-Z]+$/));

export type CustomAvatarId = typeof CustomAvatarId.Type;

export const AgentAvatarId = Schema.Union([AvatarPresetId, ShapedAvatarId, CustomAvatarId]);

export type AgentAvatarId = typeof AgentAvatarId.Type;

const piAvatar = "chef" satisfies AvatarPresetId;

const botPresetIds = avatarPresetIds.filter((id) => id !== piAvatar);

export function botAvatar(bot: {
  readonly id: string;
  readonly avatar: AgentAvatarId | null;
}): AgentAvatarId {
  if (bot.avatar) return bot.avatar;
  let hash = 0;

  for (const character of bot.id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;

  return botPresetIds[hash % botPresetIds.length]!;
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

export const modelFallbackLimit = 16;

export const ModelFallback = Schema.Struct({
  model: ModelId,
  effort: Schema.NullOr(EffortLevel),
});

export type ModelFallback = typeof ModelFallback.Type;

export const ModelFallbacks = Schema.Struct({
  models: Schema.Array(ModelFallback).check(Schema.isMaxLength(modelFallbackLimit)),
  switchAccounts: Schema.Boolean,
  switchModels: Schema.Boolean,
  billedLast: Schema.Boolean,
});

export type ModelFallbacks = typeof ModelFallbacks.Type;

export const defaultModelFallbacks: ModelFallbacks = {
  models: [],
  switchAccounts: true,
  switchModels: true,
  billedLast: true,
};

export const AgentAccountSettings = Schema.Struct({
  agentAccountId: UUID,
  models: Schema.Array(ModelPreference).check(Schema.isMaxLength(256)),
  defaultModel: Schema.NullOr(ModelId),
  defaultEffort: Schema.NullOr(EffortLevel),
  // SAFETY: Auto defers the default effort to a classifier model at run time; it sits beside defaultEffort so the stored level stays a real EffortLevel (or null) and the CHECK constraints never change. Absent decodes as false.
  defaultEffortAuto: Schema.optional(Schema.Boolean),
  // SAFETY: the highest level Auto may resolve to for this provider; absent means defaultAutoEffortCeiling (xhigh), keeping Auto one tier below max unless a provider opts in.
  autoEffortCeiling: Schema.optional(EffortLevel),
  fallbacks: Schema.optional(ModelFallbacks),
  titleModel: Schema.NullOr(ModelId),
  explorationModel: Schema.optional(ModelId),
});

export type AgentAccountSettings = typeof AgentAccountSettings.Type;

export const rephraseInstructionsLimit = 4000;

export const SpeechLanguage = Schema.Literals([
  "af",
  "am",
  "ar",
  "as",
  "az",
  "ba",
  "be",
  "bg",
  "bn",
  "bs",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fa",
  "fi",
  "fil",
  "fr",
  "gu",
  "he",
  "hi",
  "hr",
  "hu",
  "hy",
  "id",
  "is",
  "it",
  "ja",
  "ka",
  "kk",
  "km",
  "kn",
  "ko",
  "ku",
  "ky",
  "lo",
  "lt",
  "lv",
  "mk",
  "ml",
  "mn",
  "mr",
  "ms",
  "mt",
  "my",
  "nl",
  "no",
  "or",
  "pa",
  "pl",
  "pt",
  "ro",
  "ru",
  "si",
  "sk",
  "sl",
  "sq",
  "sr",
  "sv",
  "ta",
  "te",
  "tg",
  "th",
  "tk",
  "tr",
  "tt",
  "uk",
  "ur",
  "uz",
  "vi",
  "yue",
  "zh",
]);

export type SpeechLanguage = typeof SpeechLanguage.Type;

export const HuggingFaceModelId = Schema.TemplateLiteral([
  "hf:",
  Schema.String,
  "/",
  Schema.String,
]).check(Schema.isPattern(/^hf:[\w-][\w.-]{0,95}\/[\w-][\w.-]{0,95}$/));

export type HuggingFaceModelId = typeof HuggingFaceModelId.Type;

export const ListeningModelId = Schema.Union([
  Schema.Literals(["tinyasr", "parakeet-tdt-v3", "nemotron-streaming", "sense-voice", "qwen3-asr"]),
  HuggingFaceModelId,
]);

export type ListeningModelId = typeof ListeningModelId.Type;

export const SpeakingModelId = Schema.Union([
  Schema.Literals(["supertonic-3", "melo-zh-en"]),
  HuggingFaceModelId,
]);

export type SpeakingModelId = typeof SpeakingModelId.Type;

export const localVoiceLimit = 1000;

const SpeechServerField = Schema.String.check(Schema.isMaxLength(200));

export const SpeechSettings = Schema.Struct({
  engine: Schema.Literals(["local", "server"]),
  language: Schema.NullOr(SpeechLanguage),
  spokenLanguages: Schema.Array(SpeechLanguage).check(Schema.isMinLength(1)),
  listeningModel: ListeningModelId,
  speakingModel: SpeakingModelId,
  voice: Schema.Int.check(
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(localVoiceLimit - 1),
  ),
  server: Schema.Struct({
    url: Schema.String.check(Schema.isMaxLength(2048)),
    transcriptionModel: SpeechServerField,
    speechModel: SpeechServerField,
    voice: SpeechServerField,
  }),
});

export type SpeechSettings = typeof SpeechSettings.Type;

export const defaultSpeechSettings: SpeechSettings = {
  engine: "local",
  language: null,
  spokenLanguages: ["en"],
  listeningModel: "tinyasr",
  speakingModel: "supertonic-3",
  voice: 0,
  server: {
    url: "",
    transcriptionModel: "gpt-4o-mini-transcribe",
    speechModel: "gpt-4o-mini-tts",
    voice: "alloy",
  },
};

export const RephraseSettings = Schema.Struct({
  enabled: Schema.Boolean,
  model: Schema.NullOr(ModelId),
  effort: Schema.NullOr(EffortLevel),
  automatic: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  includeImages: Schema.Boolean,
  instructions: Schema.String.check(Schema.isMaxLength(rephraseInstructionsLimit)),
});

export type RephraseSettings = typeof RephraseSettings.Type;

export const defaultRephraseSettings: RephraseSettings = {
  enabled: true,
  model: null,
  effort: null,
  automatic: false,
  includeImages: true,
  instructions: "",
};

export const GenerativeUiMode = Schema.Literals(["off", "when-asked", "auto"]);

export type GenerativeUiMode = typeof GenerativeUiMode.Type;

export const CompactionWindow = Schema.Literals(["200k", "400k", "model-max"]);

export type CompactionWindow = typeof CompactionWindow.Type;

export const ThreadSettings = Schema.Struct({
  // SAFETY: settings saved before this field existed decode without it; absent means "auto", the mode every new thread already started in.
  approvalMode: Schema.optional(ApprovalMode),
  // SAFETY: settings saved before generative UI existed decode without it; absent means "when-asked".
  generativeUi: Schema.optional(GenerativeUiMode),
  watchPullRequests: Schema.optional(Schema.Boolean),
  suggestPrompts: Schema.optional(Schema.Boolean),
  compactionWindow: Schema.optional(CompactionWindow),
  backgroundCompaction: Schema.optional(Schema.Boolean),
  menuBarItem: Schema.optional(Schema.Boolean),
  keepAwake: Schema.optional(Schema.Boolean),
  keepAwakeOnBattery: Schema.optional(Schema.Boolean),
});

export type ThreadSettings = typeof ThreadSettings.Type;

export const defaultThreadSettings: ThreadSettings = {
  approvalMode: "auto",
  generativeUi: "when-asked",
};

export function threadApprovalMode(settings: ThreadSettings): ApprovalMode {
  return settings.approvalMode ?? "auto";
}

export function strictestApprovalMode(left: ApprovalMode, right: ApprovalMode): ApprovalMode {
  return ApprovalMode.literals.find((mode) => mode === left || mode === right) ?? "ask";
}

export function threadGenerativeUi(settings: ThreadSettings): GenerativeUiMode {
  return settings.generativeUi ?? "when-asked";
}

export function threadWatchPullRequests(settings: ThreadSettings): boolean {
  return settings.watchPullRequests ?? false;
}

export function threadSuggestPrompts(settings: ThreadSettings): boolean {
  return settings.suggestPrompts ?? true;
}

export function showsMenuBarItem(settings: ThreadSettings): boolean {
  return settings.menuBarItem ?? true;
}

export function threadCompactionWindow(settings: ThreadSettings): CompactionWindow {
  return settings.compactionWindow ?? "400k";
}

export function threadBackgroundCompaction(settings: ThreadSettings): boolean {
  return settings.backgroundCompaction ?? false;
}

export function threadKeepAwake(settings: ThreadSettings): boolean {
  return settings.keepAwake ?? false;
}

export function threadKeepAwakeOnBattery(settings: ThreadSettings): boolean {
  return settings.keepAwakeOnBattery ?? false;
}

// SAFETY: an interface is an OpenUI Lang program the agent showed through Chef's show_ui tool; the daemon validates it and enforces these limits before it reaches a thread.
export const interfaceProgramLimit = 32768;

export const interfaceTitleLimit = 120;

export const interfacesPerReply = 2;

export const openuiReferenceToolName = "openui_reference";

export const showUiToolName = "show_ui";

export const updateTasksToolName = "update_tasks";

export const subagentToolName = "run_subagents";

export const askMentionedAgentToolName = "ask_mentioned_agent";

export const requestCredentialToolName = "request_credential";

export const listCredentialsToolName = "list_credentials";

export const subagentTaskLimit = 16_000;

export const subagentAnswerLimit = 8_000;

export const subagentParallelLimit = 4;

// SAFETY: Chef's own presentation tools; a thread shows what they produce, never them as agent work.
export const presentationToolNames: ReadonlySet<string> = new Set([
  openuiReferenceToolName,
  showUiToolName,
  updateTasksToolName,
]);

export const agentTaskTitleLimit = 200;

export const agentTaskLimit = 50;

export const AgentTaskStatus = Schema.Literals(["pending", "in-progress", "done"]);

export type AgentTaskStatus = typeof AgentTaskStatus.Type;

export const AgentTask = Schema.Struct({
  title: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(agentTaskTitleLimit)),
  status: AgentTaskStatus,
});

export type AgentTask = typeof AgentTask.Type;

export const AgentTasks = Schema.Array(AgentTask).check(Schema.isMaxLength(agentTaskLimit));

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

export const ProviderAccountId = UUID;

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
  accountId: Schema.optional(ProviderAccountId),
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

export const ProviderAccountName = Schema.String.check(
  Schema.isPattern(/\S/),
  Schema.isMaxLength(64),
);

export const ProviderLimitStatus = Schema.Literals(["allowed", "warning", "reached"]);

export type ProviderLimitStatus = typeof ProviderLimitStatus.Type;

export const ProviderUsageWindow = Schema.Struct({
  label: Schema.String,
  usedPercent: Schema.NullOr(Schema.Number),
  resetsAt: Schema.NullOr(Schema.Number),
  status: Schema.optional(ProviderLimitStatus),
  modelFamily: Schema.optional(Schema.String),
});

export type ProviderUsageWindow = typeof ProviderUsageWindow.Type;

const limitWarningPercent = 80;

export function limitStatus({ status, usedPercent }: ProviderUsageWindow): ProviderLimitStatus {
  if (status) return status;
  if (usedPercent === null || usedPercent < limitWarningPercent) return "allowed";

  return usedPercent >= 100 ? "reached" : "warning";
}

export function currentWindows(
  windows: ReadonlyArray<ProviderUsageWindow>,
  now: number,
): ReadonlyArray<ProviderUsageWindow> {
  return windows.flatMap((window) => {
    if (window.resetsAt === null || window.resetsAt > now) return [window];
    if (window.usedPercent === null) return [];

    return [{ ...window, usedPercent: 0, resetsAt: null, status: undefined }];
  });
}

export function pressingWindow(
  windows: ReadonlyArray<ProviderUsageWindow>,
  modelId: string,
): ProviderUsageWindow | undefined {
  const own = windows.filter(
    ({ modelFamily }) => modelFamily === undefined || modelId.toLowerCase().includes(modelFamily),
  );

  const latest = (status: ProviderLimitStatus) =>
    own
      .filter((window) => limitStatus(window) === status)
      .reduce<ProviderUsageWindow | undefined>(
        (last, window) => (last && (last.resetsAt ?? 0) >= (window.resetsAt ?? 0) ? last : window),
        undefined,
      );

  return latest("reached") ?? latest("warning");
}

export const ProviderUsage = Schema.Struct({
  windows: Schema.Array(ProviderUsageWindow),
  readAt: Schema.Number,
});

export type ProviderUsage = typeof ProviderUsage.Type;

export const ProviderAccount = Schema.Struct({
  id: ProviderAccountId,
  name: Schema.String,
  method: ModelProviderLoginMethod,
  plan: Schema.NullOr(Schema.String),
  hint: Schema.NullOr(Schema.String),
  state: Schema.Literals(["ready", "used-up", "signed-out", "paused"]),
  usedUpUntil: Schema.NullOr(Schema.Number),
  billed: Schema.Boolean,
  usage: Schema.NullOr(ProviderUsage),
});

export type ProviderAccount = typeof ProviderAccount.Type;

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
  accounts: Schema.optional(Schema.Array(ProviderAccount)),
  usage: Schema.optional(Schema.NullOr(ProviderUsage)),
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

export const MissionOrigin = Schema.Union([
  Schema.Struct({ type: Schema.Literal("mission"), missionId: MissionId }),
  Schema.Struct({ type: Schema.Literal("agent-chat"), botId: BotId }),
]);

export type MissionOrigin = typeof MissionOrigin.Type;

export const Mission = Schema.Struct({
  id: MissionId,
  number: Schema.optional(Schema.Int),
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
  lastActivityAt: Schema.String,
  lastReadAt: Schema.NullOr(Schema.String),
  archivedAt: Schema.NullOr(Schema.String),
  // SAFETY: the Mission whose agent started this one with create_mission; null for a Mission the user started, or once its parent is deleted.
  parentMissionId: Schema.NullOr(MissionId),
  ownerBotId: Schema.NullOr(BotId),
  startedFrom: Schema.NullOr(MissionOrigin),
  watchPullRequests: Schema.optional(Schema.NullOr(Schema.Boolean)),
});

export type Mission = typeof Mission.Type;

export function missionWatchesPullRequests(
  mission: Pick<Mission, "watchPullRequests" | "archivedAt" | "harnessId">,
  settings: ThreadSettings,
): boolean {
  return (
    mission.archivedAt === null &&
    mission.harnessId !== null &&
    (mission.watchPullRequests ?? threadWatchPullRequests(settings))
  );
}

export const defaultMissionName = "New mission";

export const EndedRunStatus = Schema.Literals(["completed", "failed", "cancelled", "interrupted"]);

export type EndedRunStatus = typeof EndedRunStatus.Type;

export const EndedRun = Schema.Struct({ status: EndedRunStatus, endedAt: Schema.String });

export type EndedRun = typeof EndedRun.Type;

export const Thread = Schema.Struct({
  id: ThreadId,
  missionId: Schema.NullOr(MissionId),
  botId: Schema.NullOr(BotId),
  createdAt: Schema.String,
  lastActivityAt: Schema.String,
  lastReadAt: Schema.NullOr(Schema.String),
  lastEndedRun: Schema.optional(Schema.NullOr(EndedRun)),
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
  stage: Schema.optional(Schema.String),
  seconds: Schema.optional(Schema.Number),
});

export type PullRequestCheck = typeof PullRequestCheck.Type;

export const GitHubBranch = Schema.Struct({ repository: Schema.String, branch: Schema.String });

export type GitHubBranch = typeof GitHubBranch.Type;

export const PullRequestMergeMethod = Schema.Literals(["squash", "merge", "rebase"]);

export type PullRequestMergeMethod = typeof PullRequestMergeMethod.Type;

export const PullRequestReview = Schema.NullOr(
  Schema.Literals(["approved", "changes-requested", "review-required"]),
);

export type PullRequestReview = typeof PullRequestReview.Type;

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
  review: PullRequestReview,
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

export const pullRequestWatchIntervalMs = 2 * 60 * 1000;

export const pullRequestWakeUpLimit = 5;

export const pullRequestWakeUpBatch = 20;

export const PullRequestWakeUp = Schema.Struct({
  wakeUpId: UUID,
  repository: Schema.String,
  number: Schema.Int,
  url: Schema.String,
  checks: Schema.Array(Schema.String),
  changesRequested: Schema.Boolean,
  comments: Schema.Int,
  conflict: Schema.NullOr(Schema.String),
});

export type PullRequestWakeUp = typeof PullRequestWakeUp.Type;

const quantity = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export function pullRequestWakeUpParts(
  wakeUp: Omit<PullRequestWakeUp, "wakeUpId">,
): ReadonlyArray<string> {
  const reference = `#${wakeUp.number}`;

  return [
    ...(wakeUp.checks.length
      ? [
          `CI failed on ${reference}: ${wakeUp.checks.slice(0, 3).join(", ")}${wakeUp.checks.length > 3 ? ` and ${wakeUp.checks.length - 3} more` : ""}`,
        ]
      : []),
    ...(wakeUp.changesRequested
      ? [`Changes requested on ${reference}`]
      : wakeUp.comments > 0
        ? [`${quantity(wakeUp.comments, "new review comment")} on ${reference}`]
        : []),
    ...(wakeUp.conflict === null ? [] : [`${reference} conflicts with ${wakeUp.conflict}`]),
  ];
}

export const pullRequestWakeUpSummary = (wakeUp: Omit<PullRequestWakeUp, "wakeUpId">): string =>
  pullRequestWakeUpParts(wakeUp).join("; ");

export const PullRequestWatchStatus = Schema.Literals([
  "waiting",
  "watching",
  "paused",
  "ended",
  "unavailable",
  "unsupported",
]);

export type PullRequestWatchStatus = typeof PullRequestWatchStatus.Type;

export const PullRequestWatch = Schema.Struct({
  missionId: MissionId,
  repositoryId: UUID,
  status: PullRequestWatchStatus,
  message: Schema.NullOr(Schema.String),
  pullRequest: Schema.NullOr(Schema.Struct({ number: Schema.Int, url: Schema.String })),
  wakeUps: Schema.Int,
  lastWakeUp: Schema.NullOr(
    Schema.Struct({ id: UUID, summary: Schema.String, createdAt: Schema.String }),
  ),
});

export type PullRequestWatch = typeof PullRequestWatch.Type;

export const ForgeItemRelation = Schema.Literals(["review-requested", "assigned", "authored"]);

export type ForgeItemRelation = typeof ForgeItemRelation.Type;

export const ForgeItemKind = Schema.Literals(["pull-request", "issue"]);

export type ForgeItemKind = typeof ForgeItemKind.Type;

export const ForgeItemState = Schema.Literals(["open", "merged", "closed"]);

export type ForgeItemState = typeof ForgeItemState.Type;

export const ForgeRepositoryTarget = Schema.Struct({
  provider: ForgeProvider,
  hostname: ForgeHostname,
  repository: Schema.String.check(
    Schema.isMaxLength(512),
    Schema.isPattern(/^[^/\s?#%]+(?:\/[^/\s?#%]+)+$/),
  ),
});

export type ForgeRepositoryTarget = typeof ForgeRepositoryTarget.Type;

export const ForgeItemTarget = Schema.Struct({
  ...ForgeRepositoryTarget.fields,
  kind: ForgeItemKind,
  number: Schema.Int.check(Schema.isGreaterThan(0)),
});

export type ForgeItemTarget = typeof ForgeItemTarget.Type;

export const ForgeLabel = Schema.Struct({ name: Schema.String, color: Schema.String });

export type ForgeLabel = typeof ForgeLabel.Type;

export const ForgeItem = Schema.Struct({
  kind: ForgeItemKind,
  provider: ForgeProvider,
  hostname: ForgeHostname,
  repository: Schema.String,
  projectId: Schema.NullOr(ProjectId),
  number: Schema.Int,
  state: ForgeItemState,
  missionIds: Schema.Array(MissionId),
  conflicting: Schema.Boolean,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  author: Schema.NullOr(Schema.String),
  draft: Schema.Boolean,
  labels: Schema.Array(ForgeLabel),
  comments: Schema.Int,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  relations: Schema.Array(ForgeItemRelation),
  branch: Schema.NullOr(Schema.String),
  checks: Schema.NullOr(Schema.Literals(["pending", "success", "failure"])),
  review: PullRequestReview,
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

export const ForgeItemScope = Schema.Struct({
  involving: Schema.Boolean,
  state: Schema.Literals(["open", "closed"]),
});

export type ForgeItemScope = typeof ForgeItemScope.Type;

const forgeEntry = {
  id: Schema.String,
  author: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
};

export const ForgeReviewVerdict = Schema.Literals([
  "approved",
  "changes-requested",
  "commented",
  "dismissed",
]);

export type ForgeReviewVerdict = typeof ForgeReviewVerdict.Type;

export const ForgeThreadComment = Schema.Struct({ ...forgeEntry, body: Schema.String });

export type ForgeThreadComment = typeof ForgeThreadComment.Type;

export const ForgeEventKind = Schema.Literals([
  "committed",
  "labeled",
  "unlabeled",
  "assigned",
  "unassigned",
  "review-requested",
  "closed",
  "reopened",
  "merged",
  "ready",
  "draft",
  "force-pushed",
  "renamed",
  "milestoned",
  "referenced",
  "note",
]);

export type ForgeEventKind = typeof ForgeEventKind.Type;

export const ForgeTimelineEntry = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("comment"),
    ...forgeEntry,
    role: Schema.NullOr(Schema.String),
    body: Schema.String,
    reactions: Schema.Int,
  }),
  Schema.Struct({
    type: Schema.Literal("review"),
    ...forgeEntry,
    verdict: ForgeReviewVerdict,
    body: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("thread"),
    ...forgeEntry,
    path: Schema.NullOr(Schema.String),
    line: Schema.NullOr(Schema.Int),
    side: Schema.Literals(["old", "new"]),
    diff: Schema.NullOr(Schema.String),
    outdated: Schema.Boolean,
    resolved: Schema.Boolean,
    resolvable: Schema.Boolean,
    comments: Schema.Array(ForgeThreadComment),
  }),
  Schema.Struct({
    type: Schema.Literal("event"),
    ...forgeEntry,
    event: ForgeEventKind,
    detail: Schema.NullOr(Schema.String),
    label: Schema.NullOr(ForgeLabel),
  }),
]);

export type ForgeTimelineEntry = typeof ForgeTimelineEntry.Type;

export const ForgeReviewer = Schema.Struct({
  name: Schema.String,
  state: Schema.Literals(["waiting", "approved", "changes-requested", "commented"]),
});

export type ForgeReviewer = typeof ForgeReviewer.Type;

export const ForgeCommit = Schema.Struct({
  sha: Schema.String,
  title: Schema.String,
  author: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  url: Schema.NullOr(Schema.String),
});

export type ForgeCommit = typeof ForgeCommit.Type;

export const ForgeLinkedItem = Schema.Struct({
  ...ForgeItemTarget.fields,
  title: Schema.String,
  state: ForgeItemState,
  draft: Schema.Boolean,
  url: Schema.String,
});

export type ForgeLinkedItem = typeof ForgeLinkedItem.Type;

export const ForgeItemMission = Schema.Struct({ missionId: MissionId, startedAt: Schema.String });

export type ForgeItemMission = typeof ForgeItemMission.Type;

export const ForgeItemDetail = Schema.Struct({
  ...ForgeItemTarget.fields,
  projectId: Schema.NullOr(ProjectId),
  repositoryId: Schema.NullOr(UUID),
  state: ForgeItemState,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  author: Schema.NullOr(Schema.String),
  role: Schema.NullOr(Schema.String),
  reactions: Schema.Int,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  labels: Schema.Array(ForgeLabel),
  assignees: Schema.Array(Schema.String),
  milestone: Schema.NullOr(Schema.String),
  participants: Schema.Array(Schema.String),
  linked: Schema.Array(ForgeLinkedItem),
  missions: Schema.Array(ForgeItemMission),
  comments: Schema.Int,
  timeline: Schema.Array(ForgeTimelineEntry),
  timelineTruncated: Schema.Boolean,
  viewer: Schema.Struct({
    name: Schema.String,
    canWrite: Schema.Boolean,
    canEdit: Schema.Boolean,
    canComment: Schema.Boolean,
  }),
  pullRequest: Schema.NullOr(
    Schema.Struct({
      ...PullRequest.fields,
      headRepository: Schema.NullOr(Schema.String),
      commits: Schema.Array(ForgeCommit),
      commitCount: Schema.Int,
      reviewers: Schema.Array(ForgeReviewer),
      approvals: Schema.NullOr(
        Schema.Struct({ given: Schema.Int, required: Schema.NullOr(Schema.Int) }),
      ),
      pipeline: Schema.NullOr(
        Schema.Struct({ id: Schema.String, url: Schema.NullOr(Schema.String) }),
      ),
    }),
  ),
});

export type ForgeItemDetail = typeof ForgeItemDetail.Type;

export const ForgeItemFile = Schema.Struct({
  path: Schema.String,
  originalPath: Schema.NullOr(Schema.String),
  status: Schema.Literals(["added", "modified", "deleted", "renamed"]),
  additions: Schema.Int,
  deletions: Schema.Int,
  patch: Schema.NullOr(Schema.String),
});

export type ForgeItemFile = typeof ForgeItemFile.Type;

export const ForgeRepositoryChoices = Schema.Struct({
  defaultBranch: Schema.NullOr(Schema.String),
  branches: Schema.Array(Schema.String),
  labels: Schema.Array(ForgeLabel),
  people: Schema.Array(Schema.String),
  milestones: Schema.Array(Schema.String),
  template: Schema.NullOr(Schema.String),
});

export type ForgeRepositoryChoices = typeof ForgeRepositoryChoices.Type;

export const ForgeComparison = Schema.Struct({
  commits: Schema.Array(ForgeCommit),
  commitCount: Schema.Int,
  files: Schema.Int,
  additions: Schema.Int,
  deletions: Schema.Int,
  missionId: Schema.NullOr(MissionId),
  unpublished: Schema.Boolean,
});

export type ForgeComparison = typeof ForgeComparison.Type;

export const forgeReviewCommentLimit = 100;

const forgeText = Schema.String.check(Schema.isMaxLength(65536));

const forgeNames = Schema.Array(Schema.NonEmptyString.check(Schema.isMaxLength(255))).check(
  Schema.isMaxLength(100),
);

export const ForgeReviewComment = Schema.Struct({
  path: Schema.NonEmptyString,
  originalPath: Schema.NullOr(Schema.NonEmptyString),
  line: Schema.Int.check(Schema.isGreaterThan(0)),
  otherLine: Schema.NullOr(Schema.Int),
  side: Schema.Literals(["old", "new"]),
  body: forgeText,
});

export type ForgeReviewComment = typeof ForgeReviewComment.Type;

export const ForgeItemAction = Schema.Union([
  Schema.Struct({ type: Schema.Literal("comment"), body: forgeText }),
  Schema.Struct({
    type: Schema.Literal("reply"),
    threadId: Schema.NonEmptyString,
    body: forgeText,
  }),
  Schema.Struct({
    type: Schema.Literal("resolve-thread"),
    threadId: Schema.NonEmptyString,
    resolved: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("set-open"), open: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("mark-ready") }),
  Schema.Struct({ type: Schema.Literal("edit"), title: Schema.String, body: forgeText }),
  Schema.Struct({ type: Schema.Literal("set-labels"), labels: forgeNames }),
  Schema.Struct({ type: Schema.Literal("set-assignees"), assignees: forgeNames }),
  Schema.Struct({ type: Schema.Literal("set-reviewers"), reviewers: forgeNames }),
  Schema.Struct({
    type: Schema.Literal("set-milestone"),
    milestone: Schema.NullOr(Schema.NonEmptyString),
  }),
  Schema.Struct({
    type: Schema.Literal("review"),
    verdict: Schema.Literals(["comment", "approve", "request-changes"]),
    body: forgeText,
    headCommit: Schema.NonEmptyString,
    comments: Schema.Array(ForgeReviewComment).check(Schema.isMaxLength(forgeReviewCommentLimit)),
  }),
  Schema.Struct({
    type: Schema.Literal("merge"),
    headCommit: Schema.NonEmptyString,
    method: PullRequestMergeMethod,
  }),
  Schema.Struct({ type: Schema.Literal("retry-checks") }),
]);

export type ForgeItemAction = typeof ForgeItemAction.Type;

export const aiFindingLimit = 30;
export const aiReviewNoteLimit = 2000;
export const aiFindingReasonLimit = 1000;

const aiReviewText = (limit: number) =>
  Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(limit));

export const AiFindingSeverity = Schema.Literals(["blocker", "major", "minor"]);

export type AiFindingSeverity = typeof AiFindingSeverity.Type;

export const AiReviewVerdict = Schema.Literals(["no-findings", "findings"]);

export type AiReviewVerdict = typeof AiReviewVerdict.Type;

export const AiFindingEvidence = Schema.Struct({
  command: aiReviewText(2000),
  output: aiReviewText(8000),
});

export type AiFindingEvidence = typeof AiFindingEvidence.Type;

const aiFindingFields = {
  severity: AiFindingSeverity,
  path: aiReviewText(1024),
  startLine: Schema.Int.check(Schema.isGreaterThan(0)),
  endLine: Schema.Int.check(Schema.isGreaterThan(0)),
  title: aiReviewText(200),
  problem: aiReviewText(4000),
  suggestion: aiReviewText(4000),
  rule: Schema.NullOr(aiReviewText(1000)),
  evidence: Schema.NullOr(AiFindingEvidence),
  unverifiedReason: Schema.NullOr(aiReviewText(aiFindingReasonLimit)),
};

export const AiFindingReport = Schema.Struct({
  ...aiFindingFields,
  state: Schema.Literals(["confirmed", "unverified"]),
  previousId: Schema.NullOr(Schema.String),
}).check(
  Schema.makeFilter((finding) =>
    finding.endLine < finding.startLine
      ? "endLine must not come before startLine"
      : finding.state === "confirmed" && finding.evidence === null
        ? "a confirmed finding needs evidence: the command you ran and its output"
        : finding.state === "unverified" && finding.unverifiedReason === null
          ? "an unverified finding needs unverifiedReason: why you couldn't check it"
          : undefined,
  ),
);

export type AiFindingReport = typeof AiFindingReport.Type;

export const AiReviewReport = Schema.Struct({
  verdict: AiReviewVerdict,
  summary: aiReviewText(4000),
  findings: Schema.Array(AiFindingReport).check(Schema.isMaxLength(aiFindingLimit)),
}).check(
  Schema.makeFilter((report) =>
    (report.verdict === "findings") === report.findings.length > 0
      ? undefined
      : 'verdict must be "findings" when findings has items and "no-findings" when it is empty',
  ),
);

export type AiReviewReport = typeof AiReviewReport.Type;

export const AiFindingState = Schema.Literals(["confirmed", "unverified", "dismissed", "resolved"]);

export type AiFindingState = typeof AiFindingState.Type;

export const AiFinding = Schema.Struct({
  id: UUID,
  ...aiFindingFields,
  state: AiFindingState,
  dismissedReason: Schema.NullOr(Schema.String),
  publishedAt: Schema.NullOr(Schema.String),
  missionId: Schema.NullOr(MissionId),
  resolvedIn: Schema.NullOr(Schema.String),
});

export type AiFinding = typeof AiFinding.Type;

export const AiReviewStatus = Schema.Literals(["running", "completed", "failed", "stopped"]);

export type AiReviewStatus = typeof AiReviewStatus.Type;

export const ChosenModel = Schema.Struct({
  agentAccountId: Schema.String,
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(EffortLevel),
});

export type ChosenModel = typeof ChosenModel.Type;

export const AiReview = Schema.Struct({
  id: UUID,
  item: ForgeItemTarget,
  agent: Schema.Struct({ id: Schema.NullOr(BotId), name: Schema.String }),
  note: Schema.String,
  headCommit: Schema.String,
  runsCommands: Schema.Boolean,
  status: AiReviewStatus,
  message: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
  activity: Schema.NullOr(Schema.String),
  approval: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      toolName: Schema.String,
      detail: Schema.String,
      reason: Schema.NullOr(Schema.String),
    }),
  ),
  result: Schema.NullOr(Schema.Struct({ verdict: AiReviewVerdict, summary: Schema.String })),
  findings: Schema.Array(AiFinding),
});

export type AiReview = typeof AiReview.Type;

export const guideSectionLimit = 16;
export const guideQuestionLimit = 2000;

export const GuideDiagramChange = Schema.Literals(["none", "added", "changed", "removed"]);

export type GuideDiagramChange = typeof GuideDiagramChange.Type;

const guideBoxFields = {
  label: aiReviewText(60),
  detail: Schema.NullOr(aiReviewText(100)),
};

const GuideBox = Schema.Struct(guideBoxFields);

export const GuideDiagram = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("flow"),
    title: aiReviewText(100),
    nodes: Schema.Array(
      Schema.Struct({ id: aiReviewText(40), ...guideBoxFields, change: GuideDiagramChange }),
    ).check(Schema.isMinLength(2), Schema.isMaxLength(12)),
    edges: Schema.Array(
      Schema.Struct({
        from: Schema.String,
        to: Schema.String,
        label: Schema.NullOr(aiReviewText(40)),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(16)),
  }),
  Schema.Struct({
    type: Schema.Literal("sequence"),
    title: aiReviewText(100),
    actors: Schema.Array(aiReviewText(40)).check(Schema.isMinLength(2), Schema.isMaxLength(6)),
    messages: Schema.Array(
      Schema.Struct({
        from: Schema.String,
        to: Schema.String,
        text: aiReviewText(80),
        change: GuideDiagramChange,
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(12)),
  }),
  Schema.Struct({
    type: Schema.Literal("comparison"),
    title: aiReviewText(100),
    before: Schema.Array(GuideBox).check(Schema.isMinLength(1), Schema.isMaxLength(5)),
    after: Schema.Array(GuideBox).check(Schema.isMinLength(1), Schema.isMaxLength(5)),
  }),
]).check(
  Schema.makeFilter((diagram) => {
    if (diagram.type === "comparison") return undefined;
    const names = diagram.type === "flow" ? diagram.nodes.map(({ id }) => id) : diagram.actors;
    const links = diagram.type === "flow" ? diagram.edges : diagram.messages;

    if (new Set(names).size !== names.length)
      return diagram.type === "flow" ? "each node needs its own id" : "each actor must be unique";

    return links.every(({ from, to }) => names.includes(from) && names.includes(to))
      ? undefined
      : diagram.type === "flow"
        ? "from and to must be the id of a node"
        : "from and to must be one of the actors";
  }),
);

export type GuideDiagram = typeof GuideDiagram.Type;

export const GuideChange = Schema.Struct({
  path: Schema.String,
  originalPath: Schema.NullOr(Schema.String),
  status: ForgeItemFile.fields.status,
  patch: Schema.String,
});

export type GuideChange = typeof GuideChange.Type;

export const GuideQuestion = Schema.Struct({
  id: UUID,
  text: Schema.String,
  answer: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
});

export type GuideQuestion = typeof GuideQuestion.Type;

export const GuideSection = Schema.Struct({
  id: UUID,
  title: Schema.String,
  content: Schema.NullOr(
    Schema.Struct({
      text: Schema.String,
      diagram: Schema.NullOr(GuideDiagram),
      changes: Schema.Array(GuideChange),
    }),
  ),
  questions: Schema.Array(GuideQuestion),
});

export type GuideSection = typeof GuideSection.Type;

export const ReadingGuide = Schema.Struct({
  id: UUID,
  item: ForgeItemTarget,
  writer: ChosenModel,
  headCommit: Schema.String,
  status: AiReviewStatus,
  message: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  writtenAt: Schema.NullOr(Schema.String),
  sections: Schema.Array(GuideSection),
  unexplained: Schema.Array(
    Schema.Struct({ path: Schema.String, additions: Schema.Int, deletions: Schema.Int }),
  ),
});

export type ReadingGuide = typeof ReadingGuide.Type;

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

export const CommitAction = Schema.Struct({
  kind: Schema.Literal("commit"),
  message: Schema.String.check(Schema.isMaxLength(65_536)),
  amend: Schema.Boolean,
  push: Schema.Boolean,
});

export const WorkspaceGitAction = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["stage", "unstage", "discard"]),
    paths: Schema.Array(Schema.NonEmptyString).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(10_000),
    ),
  }),
  CommitAction,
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

export const WorkspaceComparison = Schema.Struct({
  changedFiles: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  additions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  deletions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export type WorkspaceComparison = typeof WorkspaceComparison.Type;

export const WorkspaceFileDiff = Schema.Struct({
  repositoryId: UUID,
  file: ChangedFile,
  original: Schema.NullOr(Schema.String),
  modified: Schema.NullOr(Schema.String),
});

export type WorkspaceFileDiff = typeof WorkspaceFileDiff.Type;

export const WorkspaceDirectoryEntry = Schema.Struct({
  name: Schema.NonEmptyString,
  kind: Schema.Literals(["file", "folder"]),
});

export type WorkspaceDirectoryEntry = typeof WorkspaceDirectoryEntry.Type;

export const WorkspaceFileContent = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("text"),
    text: Schema.String,
    version: Schema.NonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literals(["image", "audio", "video"]),
    mediaType: Schema.NonEmptyString,
    data: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("binary") }),
  Schema.Struct({ kind: Schema.Literal("too-large") }),
]);

export type WorkspaceFileContent = typeof WorkspaceFileContent.Type;

export const WorkspaceFile = Schema.Struct({
  path: Schema.NonEmptyString,
  size: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  content: WorkspaceFileContent,
});

export type WorkspaceFile = typeof WorkspaceFile.Type;

export const workspaceTextByteLimit = 2 * 1024 * 1024;

export const WorkspaceFileSave = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("saved"), version: Schema.NonEmptyString }),
  Schema.Struct({
    kind: Schema.Literal("conflict"),
    reason: Schema.Literals(["changed", "deleted"]),
  }),
]);

export type WorkspaceFileSave = typeof WorkspaceFileSave.Type;

// SAFETY: who wrote or did something in a thread. A person without a personId is the person running this Chef instance; any other person carries their own id and name, so new kinds of people need no change to stored events. A bot author carries its name as it was when it wrote, so the message still reads right after the bot is renamed or deleted.
export const Author = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("person"),
    personId: Schema.NullOr(Schema.String),
    name: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ type: Schema.Literal("pi") }),
  Schema.Struct({ type: Schema.Literal("bot"), botId: BotId, name: BotName }),
  Schema.Struct({ type: Schema.Literal("chef") }),
]);

export type Author = typeof Author.Type;

export function sameAuthor(left: Author, right: Author): boolean {
  return Match.value(left).pipe(
    Match.discriminatorsExhaustive("type")({
      person: ({ personId }) => right.type === "person" && right.personId === personId,
      pi: () => right.type === "pi",
      bot: ({ botId }) => right.type === "bot" && right.botId === botId,
      chef: () => right.type === "chef",
    }),
  );
}

// SAFETY: every thread item may name its author, so a message or an action (an approval, a rewind, a cancel) by anyone is stored and replayed without a new event shape. Absent means the item's implicit author: a message falls back to its role (see messageAuthor), any other item to whoever drives its run.
const ThreadIdentity = {
  missionId: Schema.NullOr(MissionId),
  runId: UUID,
  sequence: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  createdAt: Schema.String,
  author: Schema.optional(Author),
};

export const ThreadStatus = Schema.Literals([
  "preparing",
  "running",
  "awaiting-approval",
  ...EndedRunStatus.literals,
]);

export type ThreadStatus = typeof ThreadStatus.Type;

export const MissionActivity = Schema.Struct({
  missionId: MissionId,
  threadId: ThreadId,
  status: Schema.Literals(["preparing", "running", "awaiting-approval"]),
  startedAt: Schema.optional(Schema.String),
});

export type MissionActivity = typeof MissionActivity.Type;

export const AgentChatActivity = Schema.Struct({
  botId: BotId,
  threadId: ThreadId,
  status: MissionActivity.fields.status,
  startedAt: MissionActivity.fields.startedAt,
});

export type AgentChatActivity = typeof AgentChatActivity.Type;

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

export const credentialNamePattern = "^[A-Z][A-Z0-9_]{2,63}$";

export const CredentialName = Schema.String.check(
  Schema.isPattern(new RegExp(credentialNamePattern)),
);

export const credentialLabelLimit = 80;

export const CredentialLabel = Schema.String.check(
  Schema.isPattern(/\S/),
  Schema.isMaxLength(credentialLabelLimit),
);

export const credentialReasonLimit = 500;

export const credentialRequestLimit = 4;

export const CredentialField = Schema.Struct({
  name: CredentialName,
  label: CredentialLabel,
  saved: Schema.Boolean,
});

export type CredentialField = typeof CredentialField.Type;

export const CredentialRequest = Schema.Struct({
  reason: Schema.String.check(Schema.isMaxLength(credentialReasonLimit)),
  fields: Schema.Array(CredentialField),
});

export type CredentialRequest = typeof CredentialRequest.Type;

export const CredentialAudience = Schema.Literals(["agent", "all"]);

export type CredentialAudience = typeof CredentialAudience.Type;

export const CredentialHolder = Schema.Union([Schema.Literals(["all", "pi"]), BotId]);

export type CredentialHolder = typeof CredentialHolder.Type;

export const CredentialHolders = Schema.Array(CredentialHolder).check(Schema.isMinLength(1));

export const AgentCredential = Schema.Struct({
  id: UUID,
  name: CredentialName,
  label: CredentialLabel,
  holderIds: CredentialHolders,
  updatedAt: Schema.String,
});

export type AgentCredential = typeof AgentCredential.Type;

export const WaitingApproval = Schema.Struct({
  missionId: MissionId,
  threadId: ThreadId,
  approvalId: Schema.String,
  toolName: Schema.String,
  input: Schema.String,
  questions: Schema.optional(Schema.Array(ApprovalQuestion)),
  credentials: Schema.optional(CredentialRequest),
  alwaysAllow: Schema.optional(Schema.Struct({ label: Schema.NonEmptyString })),
  reason: Schema.optional(Schema.NonEmptyString),
  requestedAt: Schema.String,
});

export type WaitingApproval = typeof WaitingApproval.Type;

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

const ContextTokens = Schema.Number.check(Schema.isFinite(), Schema.isGreaterThan(0));

export const ContextUsage = Schema.Struct({
  usedTokens: ContextTokens,
  contextWindow: ContextTokens,
});

export type ContextUsage = typeof ContextUsage.Type;

export const GenerationKind = Schema.Literals([
  "reply",
  "title",
  "delegation",
  "rephrase",
  "draft",
  "commit-message",
  "cook-assistant",
  "prompt-suggestion",
  "ai-review",
  "reading-guide",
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

export const toolPayloadLimit = 8_000;

const ToolPayload = Schema.String.check(Schema.isMaxLength(toolPayloadLimit));

export const ToolActivity = Schema.Struct({
  callId: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
  toolName: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
  status: Schema.Literals(["pending", "running", "completed", "failed"]),
  operation: ToolOperation,
  input: Schema.optional(ToolPayload),
  output: Schema.optional(ToolPayload),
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
  Schema.Struct({ type: Schema.Literal("marketplace"), entry: Schema.String }),
  Schema.Struct({ type: Schema.Literal("user") }),
  Schema.Struct({
    type: Schema.Literal("project"),
    projectId: Schema.String,
    projectName: Schema.String,
  }),
]);

export type SkillSource = typeof SkillSource.Type;

export const InstalledSkill = Schema.Struct({
  ...Skill.fields,
  source: SkillSource,
  directory: Schema.String,
  enabled: Schema.Boolean,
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

export const PiPackageSource = Schema.String.check(
  Schema.isPattern(/^(?:\S+|(?:~?[\\/]|[A-Za-z]:[\\/])[^\r\n]+)$/),
  Schema.isMaxLength(2048),
);

export const isPiPackageSource = Schema.is(PiPackageSource);

const npmPage =
  /^https?:\/\/(?:www\.)?npmjs\.com\/package\/((?:@|%40)[^/?#@]+\/[^/?#@]+|[^/?#@]+)(?:\/v\/([^/?#]+))?\/?(?:[?#].*)?$/i;

export function npmPageSource(link: string): string | undefined {
  const [, name, version] = npmPage.exec(link) ?? [];

  if (name === undefined) return undefined;

  return `npm:${name.replace(/^%40/, "@")}${version === undefined ? "" : `@${version}`}`;
}

export const PiExtensionEntry = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  enabled: Schema.Boolean,
  source: Schema.NullOr(Schema.String),
});

export type PiExtensionEntry = typeof PiExtensionEntry.Type;

export const PiPackage = Schema.Struct({
  source: Schema.String,
  local: Schema.Boolean,
  version: Schema.NullOr(Schema.String),
  pinned: Schema.Boolean,
  updateAvailable: Schema.Boolean,
});

export type PiPackage = typeof PiPackage.Type;

export const PluginId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/),
  Schema.isMaxLength(63),
);

export const PluginManifest = Schema.Struct({
  id: PluginId,
  name: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(64))),
  sdk: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
  app: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(1024))),
  daemon: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(1024))),
});

export type PluginManifest = typeof PluginManifest.Type;

export const PluginPart = Schema.Literals(["app", "daemon"]);

export type PluginPart = typeof PluginPart.Type;

export const PluginDaemonPart = Schema.Struct({
  running: Schema.Boolean,
  problem: Schema.NullOr(Schema.String),
  overrides: Schema.Array(
    Schema.Struct({
      address: Schema.String,
      status: Schema.Literals(["on", "missing", "changed"]),
    }),
  ),
});

export type PluginDaemonPart = typeof PluginDaemonPart.Type;

export const DaemonSafeMode = Schema.Struct({
  reason: Schema.Literals(["requested", "failed-start"]),
  plugin: Schema.NullOr(Schema.String),
});

export type DaemonSafeMode = typeof DaemonSafeMode.Type;

export const InstalledPlugin = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  source: Schema.String,
  root: Schema.String,
  version: Schema.NullOr(Schema.String),
  enabled: Schema.Boolean,
  digest: Schema.NullOr(Schema.String),
  problem: Schema.NullOr(Schema.String),
  daemon: Schema.optional(PluginDaemonPart),
  hasData: Schema.optional(Schema.Boolean),
  bundled: Schema.optional(Schema.Boolean),
  newParts: Schema.optional(Schema.Array(PluginPart)),
});

export type InstalledPlugin = typeof InstalledPlugin.Type;

export const PackagePart = Schema.Literals(["app", "daemon", "pi"]);

export type PackagePart = typeof PackagePart.Type;

export const PluginUpdate = Schema.Struct({
  source: Schema.String,
  name: Schema.String,
  version: Schema.NullOr(Schema.String),
  nextVersion: Schema.NullOr(Schema.String),
  problem: Schema.NullOr(Schema.String),
  addedParts: Schema.Array(PackagePart),
  removedParts: Schema.Array(PackagePart),
  addedOverrides: Schema.Array(Schema.String),
  removedOverrides: Schema.Array(Schema.String),
});

export type PluginUpdate = typeof PluginUpdate.Type;

export { daemonPartProblem, versionProblem } from "./plugin-parts";

export const PiExtensionCatalog = Schema.Struct({
  directory: Schema.String,
  agentDirectory: Schema.String,
  extensions: Schema.Array(PiExtensionEntry),
  packages: Schema.Array(PiPackage),
  plugins: Schema.optional(Schema.Array(InstalledPlugin)),
  updatesCheckedAt: Schema.NullOr(Schema.String),
});

export type PiExtensionCatalog = typeof PiExtensionCatalog.Type;

export const replyExcerptLimit = 600;

export const McpServerName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9_-]+$/),
  Schema.isMaxLength(64),
);

export type McpServerName = typeof McpServerName.Type;

export const MentionTarget = Schema.Union([
  Schema.Struct({ type: Schema.Literal("repository"), repositoryId: UUID }),
  Schema.Struct({ type: Schema.Literal("file"), ...FileReference.fields }),
  Schema.Struct({ type: Schema.Literal("folder"), ...FileReference.fields }),
  Schema.Struct({ type: Schema.Literal("skill"), name: SkillName }),
  Schema.Struct({ type: Schema.Literal("connector"), name: McpServerName }),
  Schema.Struct({ type: Schema.Literal("mission"), missionId: MissionId }),
  Schema.Struct({ type: Schema.Literal("project"), projectId: ProjectId }),
  Schema.Struct({
    type: Schema.Literal("forge-item"),
    ...ForgeItemTarget.fields,
    title: Schema.String.check(Schema.isMaxLength(1024)),
    state: ForgeItemState,
    draft: Schema.Boolean,
  }),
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

export const MissionReportKind = Schema.Literals(["done", "failed", "waiting"]);

export type MissionReportKind = typeof MissionReportKind.Type;

export const missionWaitingReportMs = 2 * 60 * 1000;

export const missionReportDetailLimit = 4000;

export const missionReportLimit = 50;

export const ReportedMission = Schema.Struct({
  reportId: UUID,
  missionId: MissionId,
  name: Schema.String,
  kind: MissionReportKind,
});

export type ReportedMission = typeof ReportedMission.Type;

export const MissionReport = Schema.Struct({
  id: UUID,
  missionId: MissionId,
  missionName: Schema.String,
  botId: BotId,
  kind: MissionReportKind,
  detail: Schema.NullOr(Schema.String.check(Schema.isMaxLength(missionReportDetailLimit))),
  createdAt: Schema.String,
});

export type MissionReport = typeof MissionReport.Type;

export const ReactionEmoji = Schema.String.check(
  Schema.isPattern(/^[^\s\w]+$/),
  Schema.isMaxLength(16),
);

export type ReactionEmoji = typeof ReactionEmoji.Type;

export const MessageReaction = Schema.Struct({ messageId: UUID, emoji: ReactionEmoji });

export type MessageReaction = typeof MessageReaction.Type;

export const heardTextLimit = 600;

export const SpokenMessage = Schema.Struct({
  heard: Schema.NullOr(Schema.String.check(Schema.isMaxLength(heardTextLimit))),
});

export type SpokenMessage = typeof SpokenMessage.Type;

export const MessageContext = Schema.Struct({
  mentions: Schema.Array(PromptMention).check(Schema.isMaxLength(mentionCountLimit)),
  attachments: Schema.Array(MessageAttachment).check(Schema.isMaxLength(attachmentCountLimit)),
  reports: Schema.optional(
    Schema.Array(ReportedMission).check(Schema.isMaxLength(missionReportLimit)),
  ),
  pullRequests: Schema.optional(
    Schema.Array(PullRequestWakeUp).check(Schema.isMaxLength(pullRequestWakeUpBatch)),
  ),
  reaction: Schema.optional(MessageReaction),
  spoken: Schema.optional(SpokenMessage),
});

export type MessageContext = typeof MessageContext.Type;

export function messageContext(
  requested: Omit<MessageContext, "attachments">,
  attachments: MessageContext["attachments"],
): MessageContext {
  const { mentions, reports, pullRequests, reaction, spoken } = requested;

  return {
    mentions,
    attachments,
    ...(reaction ? { reaction } : undefined),
    ...(spoken ? { spoken } : undefined),
    ...(reports?.length ? { reports } : undefined),
    ...(pullRequests?.length ? { pullRequests } : undefined),
  };
}

export const HeldMessage = Schema.Struct({
  id: UUID,
  missionId: Schema.NullOr(MissionId),
  threadId: ThreadId,
  prompt: Schema.String,
  context: MessageContext,
});

export type HeldMessage = typeof HeldMessage.Type;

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

export const MarketplaceSlug = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/),
  Schema.isMaxLength(64),
);

export type MarketplaceSlug = typeof MarketplaceSlug.Type;

export const ConnectorLink = Schema.Struct({
  slug: MarketplaceSlug,
  url: McpServerUrl,
  signIn: Schema.Boolean,
  description: McpServerSettings.fields.description,
});

export type ConnectorLink = typeof ConnectorLink.Type;

export const ConnectorUpdate = ConnectorLink.mapFields(Struct.pick(["url", "signIn"]));

export type ConnectorUpdate = typeof ConnectorUpdate.Type;

export const McpServer = Schema.Struct({
  ...McpServerSettings.fields,
  signedIn: Schema.Boolean,
  status: McpServerStatus,
  connector: Schema.optional(
    Schema.Struct({
      slug: MarketplaceSlug,
      signIn: Schema.Boolean,
      edited: Schema.Boolean,
      update: Schema.NullOr(ConnectorUpdate),
    }),
  ),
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

export const AgentChangeKind = Schema.Literals(["rule", "memory", "skill"]);

export type AgentChangeKind = typeof AgentChangeKind.Type;

export const agentRuleLimit = 300;

export const proposeRuleToolName = "propose_rule";

export const AgentRuleText = Schema.String.check(
  Schema.isPattern(/\S/),
  Schema.isMaxLength(agentRuleLimit),
);

export const agentChangeSummaryLimit = 300;

export const agentMemoryFileLimit = 64 * 1024;

export const agentMemoryFileCountLimit = 500;

export const AgentMemoryName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/),
  Schema.isMaxLength(128),
);

export const AgentMemoryFile = Schema.Struct({
  name: AgentMemoryName,
  content: Schema.NullOr(Schema.String.check(Schema.isMaxLength(agentMemoryFileLimit))),
  updatedAt: Schema.String,
});

export type AgentMemoryFile = typeof AgentMemoryFile.Type;

const AgentChangeLine = {
  kind: AgentChangeKind,
  created: Schema.Boolean,
  target: Schema.NullOr(Schema.String.check(Schema.isMaxLength(128))),
  summary: Schema.String.check(Schema.isMaxLength(agentChangeSummaryLimit)),
};

export const AgentChange = Schema.Struct({
  id: UUID,
  botId: BotId,
  ...AgentChangeLine,
  before: Schema.NullOr(Schema.String),
  after: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  undoneAt: Schema.NullOr(Schema.String),
});

export type AgentChange = typeof AgentChange.Type;

export function agentChangeLabel(change: Pick<AgentChange, "kind" | "created">): string {
  return Match.value(change.kind).pipe(
    Match.when("rule", () => "Rule"),
    Match.when("memory", () => "Memory"),
    Match.when("skill", () => (change.created ? "New skill" : "Skill")),
    Match.exhaustive,
  );
}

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

export const OwnerReference = Schema.Struct({ botId: BotId, name: BotName });

export type OwnerReference = typeof OwnerReference.Type;

export const handOffNoteLimit = 4000;

export const HandOffNote = Schema.String.check(
  Schema.isPattern(/\S/),
  Schema.isMaxLength(handOffNoteLimit),
);

export const PendingHandOff = Schema.Struct({
  author: Author,
  from: Schema.NullOr(OwnerReference),
  note: HandOffNote,
});

export type PendingHandOff = typeof PendingHandOff.Type;

// SAFETY: a child run is a delegated mission when its kind is absent, a mentioned agent's public reply, a consult between agents, or a sub-agent working on one task for the run that started it; consults are no longer started, but older threads still record them.
export const ChildRunKind = Schema.Literals(["delegation", "reply", "consult", "subagent"]);

export type ChildRunKind = typeof ChildRunKind.Type;

export const AgentMessageTarget = Schema.Union([
  Schema.Struct({ type: Schema.Literal("agent"), botId: BotId, name: BotName }),
  Schema.Struct({ type: Schema.Literal("mission"), missionId: MissionId }),
]);

export type AgentMessageTarget = typeof AgentMessageTarget.Type;

export const AgentMessageStop = Schema.Literals(["exchange", "repeat", "rate"]);

export type AgentMessageStop = typeof AgentMessageStop.Type;

export const agentMessageTextLimit = 16_000;

export const agentMessageLimits = {
  exchange: 4,
  rate: 20,
  rateWindowMs: 5 * 60_000,
} as const;

export function agentMessageStopReason(stop: AgentMessageStop): string {
  return Match.value(stop).pipe(
    Match.when(
      "exchange",
      () =>
        `they already sent ${agentMessageLimits.exchange} messages back and forth in this exchange`,
    ),
    Match.when("repeat", () => "the same message was already sent in this exchange"),
    Match.when(
      "rate",
      () =>
        `they already sent ${agentMessageLimits.rate} messages to each other in the last ${agentMessageLimits.rateWindowMs / 60_000} minutes`,
    ),
    Match.exhaustive,
  );
}

export function messageAuthor(event: {
  readonly role: "user" | "assistant";
  readonly author?: Author;
}): Author {
  return (
    event.author ??
    (event.role === "user" ? { type: "person", personId: null, name: null } : { type: "pi" })
  );
}

export const MessageMatchPart = Schema.Struct({ text: Schema.String, match: Schema.Boolean });

export type MessageMatchPart = typeof MessageMatchPart.Type;

export const MessageMatch = Schema.Struct({
  messageId: UUID,
  missionId: Schema.NullOr(MissionId),
  botId: Schema.NullOr(BotId),
  name: Schema.String,
  projectName: Schema.NullOr(Schema.String),
  archived: Schema.Boolean,
  author: Author,
  createdAt: Schema.String,
  excerpt: Schema.Array(MessageMatchPart),
  score: Schema.Number,
});

export type MessageMatch = typeof MessageMatch.Type;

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
    type: Schema.Literal("context-usage"),
    usage: Schema.NullOr(ContextUsage),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("message-start"),
    messageId: UUID,
    role: Schema.Literals(["user", "assistant"]),
    context: Schema.optional(MessageContext),
    sent: Schema.optional(Schema.Boolean),
    workDone: Schema.optional(Schema.Boolean),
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
    workDone: Schema.optional(Schema.Boolean),
    images: Schema.optional(
      Schema.Array(MessageImage).check(Schema.isMaxLength(attachmentCountLimit)),
    ),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("run-status"),
    status: ThreadStatus,
    message: Schema.NullOr(Schema.String),
    reason: Schema.optional(Schema.Literal("connection")),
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
    source: Schema.optional(Schema.Literal("chef")),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("approval-requested"),
    approvalId: Schema.String,
    toolName: Schema.String,
    callId: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(256))),
    input: Schema.String,
    questions: Schema.optional(Schema.Array(ApprovalQuestion)),
    credentials: Schema.optional(CredentialRequest),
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
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("mission-started"),
    startedMissionId: MissionId,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("agent-message"),
    sender: AgentReference,
    target: AgentMessageTarget,
    ask: Schema.Boolean,
    text: Schema.optional(Schema.String.check(Schema.isMaxLength(agentMessageTextLimit))),
    stopped: Schema.optional(AgentMessageStop),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("owner-changed"),
    changedMissionId: MissionId,
    from: Schema.NullOr(OwnerReference),
    to: Schema.NullOr(OwnerReference),
    note: Schema.optional(HandOffNote),
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("agent-learned"),
    changeId: UUID,
    proposalId: Schema.optional(UUID),
    ...AgentChangeLine,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("rule-proposed"),
    proposalId: UUID,
    rule: AgentRuleText,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("rule-refused"),
    proposalId: UUID,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("agent-change-undone"),
    changeId: UUID,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("reaction-removed"),
    ...MessageReaction.fields,
  }),
  Schema.Struct({
    ...ThreadIdentity,
    type: Schema.Literal("tasks-updated"),
    tasks: AgentTasks,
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

const reactionKey = ({ messageId, emoji }: MessageReaction) => `${messageId}:${emoji}`;

export function reactionRun(
  events: ReadonlyArray<ThreadEvent>,
  reaction: MessageReaction,
): string | null {
  const wanted = reactionKey(reaction);
  let runId: string | null = null;

  for (const event of withoutRewoundRuns(events))
    if (event.type === "message-start" && event.context?.reaction) {
      if (reactionKey(event.context.reaction) === wanted) runId = event.runId;
    } else if (event.type === "reaction-removed" && reactionKey(event) === wanted) runId = null;

  return runId;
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

export const MarketplaceCategory = Schema.Struct({
  slug: MarketplaceSlug,
  label: Schema.NonEmptyString,
});

export type MarketplaceCategory = typeof MarketplaceCategory.Type;

const MarketplaceEntry = Schema.Struct({
  slug: MarketplaceSlug,
  summary: Schema.NonEmptyString,
  description: Schema.String,
  category: MarketplaceSlug,
  version: Schema.NonEmptyString,
  author: Schema.NonEmptyString,
  license: Schema.NonEmptyString,
  default: Schema.optional(Schema.Boolean),
});

export const MarketplaceUpstream = Schema.Struct({
  repository: Schema.String.check(Schema.isPattern(/^https:\/\/\S+$/)),
  commit: Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/)),
  path: Schema.String,
});

export type MarketplaceUpstream = typeof MarketplaceUpstream.Type;

export const MarketplaceSkillEntry = Schema.Struct({
  ...MarketplaceEntry.fields,
  upstream: Schema.optional(MarketplaceUpstream),
});

export const MarketplacePackEntry = Schema.Struct({
  ...MarketplaceSkillEntry.fields,
  sections: Schema.Array(
    Schema.Struct({ label: Schema.NonEmptyString, prefix: Schema.optional(Schema.String) }),
  ),
});

const MarketplaceAgentEntry = Schema.Struct({
  ...MarketplaceEntry.fields,
  name: BotName,
  title: Bot.fields.title,
  avatar: AgentAvatarId,
  requires: Schema.Array(MarketplaceSlug),
  focused: Schema.Boolean,
  builtinSkills: Schema.Array(SkillName),
});

export const MarketplacePlugin = Schema.Struct({
  slug: MarketplaceSlug,
  summary: Schema.NonEmptyString,
  description: Schema.String,
  license: Schema.NonEmptyString,
  author: Schema.NonEmptyString,
  source: PiPackageSource,
  name: Schema.optional(Schema.NonEmptyString.check(Schema.isMaxLength(64))),
  parts: Schema.optional(Schema.Array(PackagePart)),
  example: Schema.optional(Schema.Boolean),
});

export type MarketplacePlugin = typeof MarketplacePlugin.Type;

export const ListedChefPlugin = Schema.Struct({
  ...MarketplacePlugin.fields,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
  parts: Schema.NonEmptyArray(PackagePart),
  sdk: PluginManifest.fields.sdk,
});

export type ListedChefPlugin = typeof ListedChefPlugin.Type;

export const MarketplaceConnector = Schema.Struct({
  slug: MarketplaceSlug,
  name: Schema.NonEmptyString,
  summary: Schema.NonEmptyString.check(Schema.isMaxLength(mcpDescriptionLimit)),
  description: McpServerSettings.fields.description,
  category: MarketplaceSlug,
  author: Schema.NonEmptyString,
  url: McpHttpTransport.fields.url,
  signIn: Schema.Boolean,
  setup: Schema.optional(Schema.NonEmptyString),
  registry: Schema.optional(Schema.NonEmptyString),
  logo: Schema.optional(
    Schema.String.check(Schema.isPattern(/^data:image\/(svg\+xml|png);base64,[A-Za-z0-9+/=]+$/)),
  ),
});

export type MarketplaceConnector = typeof MarketplaceConnector.Type;

export const CatalogTimestamp = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
);

export const BundledConnectors = Schema.Struct({
  updatedAt: CatalogTimestamp,
  categories: Schema.Array(MarketplaceCategory),
  connectors: Schema.Array(MarketplaceConnector),
});

export type BundledConnectors = typeof BundledConnectors.Type;

export const ConnectorListing = Schema.Struct({
  ...BundledConnectors.fields,
  retired: Schema.Array(MarketplaceConnector),
});

export type ConnectorListing = typeof ConnectorListing.Type;

export const ConnectorUpdates = Schema.Struct({
  automatic: Schema.Boolean,
  revision: Schema.String,
});

export type ConnectorUpdates = typeof ConnectorUpdates.Type;

export const ListedAgent = Schema.Struct({
  ...MarketplaceAgentEntry.fields,
  previousNames: Schema.optional(Schema.Array(BotName)),
  succeeds: Schema.optional(Schema.Struct({ name: BotName, digests: Schema.Array(Schema.String) })),
});

export type ListedAgent = typeof ListedAgent.Type;

export const MarketplaceAgent = Schema.Struct({
  ...MarketplaceAgentEntry.fields,
  instructions: Bot.fields.instructions,
});

export type MarketplaceAgent = typeof MarketplaceAgent.Type;

export const MarketplaceSkill = Schema.Struct({
  ...MarketplaceSkillEntry.fields,
  files: Schema.Array(Schema.String),
});

export type MarketplaceSkill = typeof MarketplaceSkill.Type;

export const MarketplacePack = Schema.Struct({
  ...MarketplacePackEntry.fields,
  skills: Schema.Array(Skill),
});

export type MarketplacePack = typeof MarketplacePack.Type;

export const MarketplaceKind = Schema.Literals(["agent", "skill", "pack"]);

export type MarketplaceKind = typeof MarketplaceKind.Type;

export const MarketplaceAgentField = Schema.Literals(["title", "description", "instructions"]);

export type MarketplaceAgentField = typeof MarketplaceAgentField.Type;

export const MarketplaceInstall = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("agent"),
    slug: MarketplaceSlug,
    version: Schema.String,
    botId: BotId,
    edited: Schema.Array(MarketplaceAgentField),
  }),
  Schema.Struct({
    kind: Schema.Literals(["skill", "pack"]),
    slug: MarketplaceSlug,
    version: Schema.String,
    skills: Schema.Array(SkillName),
    edited: Schema.Array(SkillName),
  }),
]);

export type MarketplaceInstall = typeof MarketplaceInstall.Type;

export const HostedCatalogState = Schema.Literals(["ready", "loading", "unavailable"]);

export type HostedCatalogState = typeof HostedCatalogState.Type;

export const MarketplaceCatalog = Schema.Struct({
  version: Schema.String,
  hosted: Schema.optional(HostedCatalogState),
  categories: Schema.Array(MarketplaceCategory),
  agents: Schema.Array(MarketplaceAgent),
  skills: Schema.Array(MarketplaceSkill),
  packs: Schema.Array(MarketplacePack),
  plugins: Schema.Array(MarketplacePlugin),
  connectors: Schema.Array(MarketplaceConnector),
  retiredConnectors: Schema.optional(Schema.Array(MarketplaceConnector)),
  installs: Schema.Array(MarketplaceInstall),
});

export type MarketplaceCatalog = typeof MarketplaceCatalog.Type;

export const StoredMarketplaceInstall = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("agent"),
    slug: MarketplaceSlug,
    version: Schema.String,
    botId: BotId,
    baseline: Schema.NullOr(
      Schema.Struct({
        title: Schema.String,
        description: Schema.String,
        instructions: Schema.String,
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literals(["skill", "pack"]),
    slug: MarketplaceSlug,
    version: Schema.String,
    digests: Schema.Record(Schema.String, Schema.String),
  }),
]);

export type StoredMarketplaceInstall = typeof StoredMarketplaceInstall.Type;
