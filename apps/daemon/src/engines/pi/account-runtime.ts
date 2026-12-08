import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, delimiter, join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { type BotSkills, botUsesSkill, type EffortLevel, isClassifierModelApi } from "@chef/domain";
import type { ClassifierApi, ClassifierModel } from "@earendil-works/pi-ai";
import type {
  AgentSession,
  LoadSkillsResult,
  ModelRuntime,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { Result, Schema } from "effect";
import { log } from "evlog";

import { installBuiltinSkills } from "../../skills/builtin";
import { piExtensionUiContext, type PiDialogHandler } from "./extension-ui";
import { chefMcpNotice, mcpRunTools, piMcpExtensions, type McpScope } from "./mcp";
import { PiModelDiscovery } from "./model-discovery";
import type { PiExtensionsHost, PiRuntime } from "./runtime";
import {
  type PiModel,
  type PiThinkingLevel,
  type PiExtension,
  type PiTool,
  loadPiSdk,
} from "./sdk";
import { type StallWatch, watchStalls } from "./stream-watchdog";

// SAFETY: pi-anthropic-auth ships only TypeScript source (pi.extensions -> "src/index.ts", no compiled main), so importing its factory would drag third-party TS into Chef's typecheck and bundle; Chef instead hands the SDK the package's on-disk entry and the SDK's own loader transpiles it, so its import("@earendil-works/pi-ai/compat") reaches the same node_modules copy the SDK uses. As an additionalExtensionPath it bypasses noExtensions, so its OAuth shaping also reaches restricted sessions; it is Chef-vendored, not user code.
const anthropicAuthExtensionPath = createRequire(import.meta.url).resolve(
  "@gotgenes/pi-anthropic-auth/src/index.ts",
);

const sessionVariables: ReadonlySet<string> = new Set([
  "PI_SESSION_ID",
  "PI_SESSION_FILE",
  "PI_PROVIDER",
  "PI_MODEL",
  "PI_REASONING_LEVEL",
]);

// SAFETY: Pi builds a command's environment from the daemon's own process.env; the account's environment, which has no inherited GIT_* variables, replaces it, keeping only what Pi adds: its managed bin folder first on PATH and the PI_* session variables.
function toolEnvironment(
  account: Readonly<Record<string, string | undefined>>,
  pi: NodeJS.ProcessEnv,
  binDirectory: string,
): NodeJS.ProcessEnv {
  const pathKey = Object.keys(account).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const entries = (account[pathKey] ?? "").split(delimiter).filter(Boolean);

  return {
    ...Object.fromEntries(Object.entries(account).filter(([key]) => !sessionVariables.has(key))),
    ...Object.fromEntries(Object.entries(pi).filter(([key]) => sessionVariables.has(key))),
    [pathKey]: [binDirectory, ...entries.filter((entry) => entry !== binDirectory)].join(delimiter),
  };
}

export interface PiSessionOpen {
  readonly session: AgentSession;
  // SAFETY: bindExtensions is what emits session_start, and an extension dialog or a slow MCP connection during it must not block opening the session, or the event stream that carries the dialog to the user would never start; callers await `bound` before the first prompt instead. It never rejects: failures arrive through notify.
  readonly bound: Promise<void>;
  // SAFETY: whether the context files (AGENTS.md and the like) Pi put in the system prompt are still what is on disk; a session kept across messages reopens once they change, as a fresh session would read them anew.
  readonly contextCurrent: () => boolean;
}

export interface PiSessionRequest {
  readonly cwd: string;
  readonly resume: string | null;
  // SAFETY: a session entry to continue from instead of the session's latest one, set after the thread was rewound.
  readonly resumeAt?: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly systemPrompt?: string;
  readonly tools?: readonly string[];
  readonly model: PiModel | undefined;
  readonly thinkingLevel: PiThinkingLevel | undefined;
  readonly extension: PiExtension;
  readonly customTools: readonly PiTool[];
  readonly appendSystemPrompt?: string;
  readonly mcp?: McpScope;
  readonly skills?: BotSkills;
  readonly extensions?: boolean;
  readonly dialog?: PiDialogHandler;
  readonly notify?: (level: "info" | "warning" | "error", text: string) => void;
}

// SAFETY: Chef's defaults; nothing is read from Pi's settings files, and attribution headers that count as install telemetry stay off.
const chefSettings: Parameters<typeof SettingsManager.inMemory>[0] = {
  compaction: { enabled: true },
  retry: { enabled: true },
  enableInstallTelemetry: false,
  enableAnalytics: false,
};

const perMessageEffortApis: ReadonlySet<string> = new Set([
  "openai-responses",
  "anthropic-messages",
]);

const supportsMidConvoEffort = Schema.is(
  Schema.Struct({ supportsMidConvoEffort: Schema.Literal(true) }),
);

type PiSdk = Awaited<ReturnType<typeof loadPiSdk>>;

type ExtensionSettings = Awaited<ReturnType<PiExtensionsHost["sessionSettings"]>>;

const noExtensionSettings: ExtensionSettings = { extensions: [], packages: [] };

function chefSettingsManager(sdk: PiSdk, extensions: ExtensionSettings): SettingsManager {
  const settings = { ...chefSettings };

  if (extensions.extensions.length > 0) settings.extensions = [...extensions.extensions];

  if (extensions.packages.length > 0) settings.packages = [...extensions.packages];

  return sdk.SettingsManager.inMemory(settings, { projectTrusted: false });
}

const explain = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

// SAFETY: a bot loads only the skills it may use; Pi lists every loaded skill in the system prompt and reads it on demand, so a skill filtered out here never reaches the model.
const scopeSkills =
  (scope: BotSkills) =>
  (loaded: LoadSkillsResult): LoadSkillsResult => ({
    ...loaded,
    skills: loaded.skills.filter((skill) => botUsesSkill(scope, skill.name)),
  });

// SAFETY: every model request of a session (turns, compaction, summaries, cache warming) goes through the runtime's streamSimple, so the stall watchdog wraps it here instead of replacing the agent's stream function, whose identity Pi uses to resolve OAuth for summaries.
function watchRuntimeStalls(runtime: ModelRuntime, watch: StallWatch): void {
  const streamSimple = runtime.streamSimple.bind(runtime);

  runtime.streamSimple = (model, context, options) =>
    watch.apis.has(model.api)
      ? watchStalls(
          model,
          options?.signal,
          (signal) => streamSimple(model, context, { ...options, signal }),
          watch,
        )
      : streamSimple(model, context, options);
}

export class PiAccountRuntime {
  private modelRuntime: Promise<ModelRuntime> | undefined;
  private discovery: PiModelDiscovery | undefined;
  private extensionProviders:
    | { readonly revision: number; readonly loaded: Promise<void> }
    | undefined;

  private readonly providerOwners = new Map<string, string>();

  constructor(
    private readonly runtime: PiRuntime,
    readonly agentAccountId: string,
  ) {}

  // SAFETY: catalogs come from Pi's bundled data, the optional models.json, Chef's discovered models and the providers enabled user extensions register; allowModelNetwork stays off so opening the runtime never reaches the network.
  async models(): Promise<ModelRuntime> {
    this.modelRuntime ??= this.createModelRuntime().catch((cause: unknown) => {
      this.modelRuntime = undefined;

      throw cause;
    });

    const modelRuntime = await this.modelRuntime;

    await this.loadExtensionProviders(modelRuntime);

    return modelRuntime;
  }

  async availableModels(): Promise<readonly PiModel[]> {
    return (await this.models()).getAvailable();
  }

  // SAFETY: asks the provider itself which models the account can use, so a model released after this Pi build is listed; opening a session never waits on it.
  async discoverModels(signal: AbortSignal): Promise<void> {
    const runtime = await this.models();

    await this.discovery?.refresh(runtime, signal);
  }

  async availableModel(provider: string, id: string): Promise<PiModel | undefined> {
    return (await (await this.models()).getAvailable(provider)).find((model) => model.id === id);
  }

  // SAFETY: returns a classifier model (Pi's ClassifierModel) Chef can call for its own built-in operations, preferring a recognized classifier/decision API family (Jev, Clef, decisions) and otherwise any available one, since classify() answers the effort question regardless of provider. getAvailableOfType only lists classifiers whose provider has working credentials.
  async availableClassifier(): Promise<ClassifierModel<ClassifierApi> | undefined> {
    const runtime = await this.models();
    const classifiers = await runtime.getAvailableOfType("classifier");

    return classifiers.find((model) => isClassifierModelApi(model.api)) ?? classifiers[0];
  }

  async hasClassifier(): Promise<boolean> {
    return (await this.availableClassifier()) !== undefined;
  }

  // SAFETY: the effort levels a chat model actually exposes, derived the same way the model catalog is, so Auto resolution offers exactly the tiers the engine can apply.
  async modelEffortLevels(provider: string, id: string): Promise<readonly EffortLevel[]> {
    const { piAgentModel } = await import("./accounts");
    const native = await this.availableModel(provider, id);

    return native ? (piAgentModel(native)?.effortLevels ?? []) : [];
  }

  // SAFETY: Pi sends an effort change as a per-message control only on these two APIs, and only for models flagged supportsMidConvoEffort; everywhere else it changes the request-level effort, which invalidates the prompt cache. Sign in with ChatGPT rejects that per-message control, so Pi falls back to the request-level effort there too.
  async keepsCacheOnMidTurnEffort(model: PiModel): Promise<boolean> {
    return (
      perMessageEffortApis.has(model.api) &&
      supportsMidConvoEffort(model.compat) &&
      !(await this.rejectsConfigurationUpdates(model))
    );
  }

  private async rejectsConfigurationUpdates(model: PiModel): Promise<boolean> {
    return (
      model.api === "openai-responses" &&
      model.provider === "openai" &&
      (await this.models()).isUsingOAuth(model.provider)
    );
  }

  async createSession(request: PiSessionRequest): Promise<PiSessionOpen> {
    const sdk = await loadPiSdk();
    const modelRuntime = await this.models();
    const { agentDir, sessionDir, skillsDir, builtinSkillsDir } = this.runtime.paths;

    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    await mkdir(sessionDir, { recursive: true, mode: 0o700 });
    await installBuiltinSkills(builtinSkillsDir);

    const mcp =
      request.mcp && this.runtime.mcp ? await this.runtime.mcp.session(request.mcp) : undefined;

    const mcpExtensions =
      mcp && (mcp.config.servers.length > 0 || mcp.config.errors.length > 0)
        ? await piMcpExtensions(sdk, mcp, request.environment)
        : [];

    // SAFETY: project trust stays off, so no workspace .pi extension, setting, skill, prompt, theme or SYSTEM.md ever loads; when the caller opts into extensions, Pi's own discovery loads what the user dropped into Chef's agent directory (files, folder indexes, package.json manifests), plus the packages Chef installed and recorded in its database, minus Chef's disabled entries injected as Pi's native "-path" overrides, which filter them before any code runs. The only skills are the ones that ship with Chef and the ones Chef installed in its own skills directory, passed as explicit paths (noSkills only drops discovered paths); built-ins come first, so on a name clash Pi keeps the built-in.
    const extensionSettings =
      request.extensions && this.runtime.extensions
        ? await this.runtime.extensions.sessionSettings()
        : noExtensionSettings;

    const settingsManager = chefSettingsManager(sdk, extensionSettings);

    const resourceLoader = new sdk.DefaultResourceLoader({
      cwd: request.cwd,
      agentDir,
      settingsManager,
      extensionFactories: [{ name: "chef", factory: request.extension }, ...mcpExtensions],
      additionalExtensionPaths: [anthropicAuthExtensionPath],
      noExtensions: !request.extensions,
      noSkills: true,
      additionalSkillPaths: [builtinSkillsDir, skillsDir],
      skillsOverride: request.skills && scopeSkills(request.skills),
      noPromptTemplates: true,
      noThemes: true,
      systemPromptOverride:
        request.systemPrompt === undefined ? undefined : () => request.systemPrompt,
      appendSystemPromptOverride: (base) =>
        request.appendSystemPrompt === undefined ? base : [...base, request.appendSystemPrompt],
    });

    await resourceLoader.reload();

    for (const failed of resourceLoader.getExtensions().errors)
      request.notify?.(
        "error",
        `Pi extension ${basename(failed.path)} failed to load: ${failed.error}`,
      );

    const sessionManager =
      request.resume === null
        ? sdk.SessionManager.create(request.cwd, sessionDir)
        : sdk.SessionManager.open(
            this.runtime.sessionFile(request.resume),
            sessionDir,
            request.cwd,
          );

    // SAFETY: a rewound thread continues in a new session file holding only the path up to its checkpoint, so the dropped turns never reach the model and the original transcript stays intact.
    if (request.resume !== null && request.resumeAt !== undefined) {
      if (!sessionManager.getEntry(request.resumeAt))
        throw new Error(
          "This thread's rewind point is missing from its Pi session, so Chef can't continue from it.",
        );

      sessionManager.createBranchedSession(request.resumeAt);
    }

    const binDirectory = join(sdk.getAgentDir(), "bin");
    // SAFETY: a custom tool named bash replaces Pi's built-in one; this is Pi's own bash tool, given the account environment through its spawn hook.
    const bash = sdk.defineTool(
      sdk.createBashToolDefinition(request.cwd, {
        spawnHook: (context) => ({
          ...context,
          env: toolEnvironment(request.environment, context.env, binDirectory),
        }),
      }),
    );

    const { session } = await sdk.createAgentSession({
      cwd: request.cwd,
      agentDir,
      modelRuntime,
      model: request.model,
      thinkingLevel: request.thinkingLevel,
      resourceLoader,
      settingsManager,
      sessionManager,
      customTools: [...request.customTools, bash],
      // SAFETY: an explicit allowlist also filters custom tools, so Chef's own tools are named alongside the built-ins it keeps; bash stays only when the allowlist names it. A restricted run keeps the MCP tools of its scope, whose every call still passes Chef's approval gate, plus codemode and tool_search, the only way to reach a server whose exposure is not direct; they reach no built-in the allowlist drops, since Pi never registers those.
      tools:
        request.tools === undefined
          ? undefined
          : [
              ...request.tools,
              ...request.customTools.map((tool) => tool.name),
              ...(mcpExtensions.length > 0 ? mcpRunTools : []),
            ],
    });

    // SAFETY: bindExtensions is what emits session_start — Pi's MCP extension connects its servers there, and a user extension's startup (state loading, dialogs, notifications) happens there too. The binding runs detached: its dialog prompts and MCP startup reports travel through the session's event stream, which only starts flowing once opening returns, so awaiting it here would deadlock the very UI that answers it. A failed binding is reported through notify and never rejects `bound`.
    const bound = session
      .bindExtensions({
        uiContext: piExtensionUiContext({
          session,
          notify: (message, type) => request.notify?.(type ?? "info", chefMcpNotice(message)),
          dialog: request.dialog,
        }),
        mode: "rpc",
        commandContextActions: {
          waitForIdle: () => session.waitForIdle(),
          reload: () => session.reload(),
          // SAFETY: Chef owns the session lifecycle (threads, resume, branching), so the session-replacing commands report a cancellation instead of swapping Pi's session under the run; reload only rediscovers resources and re-emits session_start on this same session.
          newSession: async () => ({ cancelled: true }),
          fork: async () => ({ cancelled: true }),
          navigateTree: async () => ({ cancelled: true }),
          switchSession: async () => ({ cancelled: true }),
        },
        onError: (error) =>
          request.notify?.(
            "error",
            `Pi extension ${basename(error.extensionPath)} failed in ${error.event}: ${error.error}`,
          ),
      })
      .catch((cause: unknown) => {
        request.notify?.(
          "error",
          `Pi extensions failed to start: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      });

    const loaded = resourceLoader.getAgentsFiles().agentsFiles;
    const contextCurrent = () =>
      isDeepStrictEqual(sdk.loadProjectContextFiles({ cwd: request.cwd, agentDir }), loaded);

    return { session, bound, contextCurrent };
  }

  private async createModelRuntime(): Promise<ModelRuntime> {
    const sdk = await loadPiSdk();
    const { modelsPath, discoveredModelsPath } = this.runtime.paths;
    const discovery = new PiModelDiscovery(discoveredModelsPath);

    await mkdir(this.runtime.paths.root, { recursive: true, mode: 0o700 });

    // SAFETY: the first refresh waits until discovery has seen the models Pi ships, before any discovered model is overlaid on them.
    const modelRuntime = await sdk.ModelRuntime.create({
      credentials: this.runtime.credentials(this.agentAccountId),
      modelsPath,
      modelsStore: discovery,
      allowModelNetwork: false,
      refreshOnCreate: false,
    });

    discovery.capture(modelRuntime);
    watchRuntimeStalls(modelRuntime, this.runtime.stallWatch);

    for (const provider of this.runtime.nativeProviders)
      modelRuntime.registerNativeProvider(provider);

    // SAFETY: registration refreshes in the background; wait for it offline so the first availability read already sees these providers.
    await modelRuntime.refresh({ allowNetwork: false });
    this.discovery = discovery;

    return modelRuntime;
  }

  private loadExtensionProviders(modelRuntime: ModelRuntime): Promise<void> {
    const host = this.runtime.extensions;

    if (!host) return Promise.resolve();

    const revision = host.revision;
    const current = this.extensionProviders;

    if (current?.revision === revision) return current.loaded;

    const loaded = (current?.loaded ?? Promise.resolve())
      .then(() => this.registerExtensionProviders(host, modelRuntime))
      .catch((cause: unknown) =>
        log.warn({ action: "pi_extension_catalog_failed", error: explain(cause) }),
      );

    this.extensionProviders = { revision, loaded };

    return loaded;
  }

  private async registerExtensionProviders(
    host: PiExtensionsHost,
    modelRuntime: ModelRuntime,
  ): Promise<void> {
    const sdk = await loadPiSdk();
    const { agentDir } = this.runtime.paths;

    await mkdir(agentDir, { recursive: true, mode: 0o700 });

    const loader = new sdk.DefaultResourceLoader({
      cwd: agentDir,
      agentDir,
      settingsManager: chefSettingsManager(sdk, await host.sessionSettings()),
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });

    await loader.reload();

    const { extensions, errors, runtime } = loader.getExtensions();
    const enabled = new Set(extensions.map((extension) => extension.path));

    for (const failed of errors)
      log.warn({
        action: "pi_extension_catalog_load_failed",
        extension: basename(failed.path),
        error: failed.error,
      });

    for (const [provider, owner] of this.providerOwners)
      if (!enabled.has(owner)) {
        modelRuntime.unregisterProvider(provider);
        this.providerOwners.delete(provider);
      }

    const registrations = [
      ...runtime.pendingProviderRegistrations.map(({ name, config, extensionPath }) => ({
        provider: name,
        extensionPath,
        register: () => modelRuntime.registerProvider(name, config),
      })),
      ...runtime.pendingNativeProviderRegistrations.map(({ provider, extensionPath }) => ({
        provider: provider.id,
        extensionPath,
        register: () => modelRuntime.registerNativeProvider(provider),
      })),
    ];

    runtime.pendingProviderRegistrations = [];
    runtime.pendingNativeProviderRegistrations = [];

    for (const { provider, extensionPath, register } of registrations) {
      const registered = Result.try(register);

      if (Result.isSuccess(registered)) this.providerOwners.set(provider, extensionPath);
      else
        log.warn({
          action: "pi_extension_provider_failed",
          extension: basename(extensionPath),
          provider,
          error: explain(registered.failure),
        });
    }

    await modelRuntime.refresh({ allowNetwork: false });
  }
}
