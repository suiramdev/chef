import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, delimiter, join, relative, resolve, isAbsolute } from "node:path";

import type { Database } from "@chef/database";
import { type EffortLevel, isClassifierModelApi } from "@chef/domain";
import type {
  Api,
  ClassifierApi,
  ClassifierModel,
  Credential,
  CredentialInfo,
  CredentialStore,
  ImageContent,
  Model,
  Provider,
} from "@earendil-works/pi-ai";
import type * as PiSdkModule from "@earendil-works/pi-coding-agent";
import type {
  AgentSession,
  ExtensionFactory,
  ModelRuntime,
  SettingsManager,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Effect, Schema } from "effect";
import { log } from "evlog";
import { satisfies } from "semver";

import { runPromise } from "../../errors";
import type { SecretStore } from "../../secrets";
import { skillLocation } from "../../skills";
import { piExtensionUiContext, type PiDialogHandler } from "./PiExtensionUi";
import {
  chefMcpNotice,
  mcpRunTools,
  piMcpExtensions,
  type McpScope,
  type PiMcpHost,
} from "./PiMcp";
import { PiModelDiscovery } from "./PiModelDiscovery";

type PiSdk = typeof PiSdkModule;

// SAFETY: pi-anthropic-auth ships only TypeScript source (pi.extensions -> "src/index.ts", no compiled main), so importing its factory would drag third-party TS into Chef's typecheck and bundle; Chef instead hands the SDK the package's on-disk entry and the SDK's own loader transpiles it, so its import("@earendil-works/pi-ai/compat") reaches the same node_modules copy the SDK uses. As an additionalExtensionPath it bypasses noExtensions, so its OAuth shaping also reaches restricted sessions; it is Chef-vendored, not user code.
const anthropicAuthExtensionPath = createRequire(import.meta.url).resolve(
  "@gotgenes/pi-anthropic-auth/src/index.ts",
);

export type PiModel = Model<Api>;

export type PiImage = ImageContent;

export type PiThinkingLevel = Parameters<AgentSession["setThinkingLevel"]>[0];

export type PiAgentSession = AgentSession;

export type PiExtension = ExtensionFactory;

export type PiTool = ToolDefinition;

export type PiCredentialDatabase = Pick<
  Database,
  "piCredential" | "piCredentialTypes" | "savePiCredential" | "deletePiCredential"
>;

const minimumNode = "22.19.0";

class PiUnavailableError extends Error {}

let agentDirectory: string | undefined;

// SAFETY: Pi reads its agent directory from the process-wide PI_CODING_AGENT_DIR, and its tool manager fixes the managed bin folder (where it finds or downloads rg and fd, and which leads every bash PATH) when the SDK first evaluates; unset, both fall back to ~/.pi/agent. The daemon owns one data directory, so the first runtime claims it, before any SDK import, and it never moves.
function claimAgentDirectory(directory: string): void {
  if (agentDirectory !== undefined) return;
  agentDirectory = directory;
  process.env.PI_CODING_AGENT_DIR = directory;
}

// SAFETY: a dynamic import is required: the SDK loads only when Pi is used, so an older system Node or a broken install marks Pi unavailable instead of stopping the daemon.
export const loadPiSdk = (): Promise<PiSdk> =>
  runPromise(
    agentDirectory === undefined
      ? Effect.fail(new PiUnavailableError("Chef's Pi runtime isn't open yet."))
      : satisfies(process.versions.node, `>=${minimumNode}`)
        ? Effect.tryPromise({
            try: () => import("@earendil-works/pi-coding-agent"),
            catch: (cause) =>
              new PiUnavailableError(
                `Chef couldn't load its Pi runtime. ${cause instanceof Error ? cause.message : String(cause)}`,
                { cause },
              ),
          })
        : Effect.fail(
            new PiUnavailableError(
              `Pi needs Node.js ${minimumNode} or later, and Chef's daemon runs on Node.js ${process.versions.node}. Update Node.js, then refresh providers.`,
            ),
          ),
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

const StoredCredential = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("api_key"),
      key: Schema.optional(Schema.String),
      env: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    }),
    Schema.StructWithRest(
      Schema.Struct({
        type: Schema.Literal("oauth"),
        refresh: Schema.String,
        access: Schema.String,
        expires: Schema.Number,
      }),
      [Schema.Record(Schema.String, Schema.Unknown)],
    ),
  ]),
);

const decodeCredential = Schema.decodeUnknownSync(StoredCredential);
const encodeCredential = Schema.encodeSync(StoredCredential);

// SAFETY: each credential is sealed whole with the account and provider as AES-GCM context, so a row moved to another account or provider never opens; only its type is stored in the clear.
class ChefCredentialStore implements CredentialStore {
  private readonly operations = new Map<string, Promise<void>>();

  constructor(
    private readonly database: PiCredentialDatabase,
    private readonly secrets: SecretStore,
    private readonly agentAccountId: string,
  ) {}

  async read(providerId: string): Promise<Credential | undefined> {
    const row = await this.database.piCredential(this.agentAccountId, providerId);

    if (!row) return undefined;

    return decodeCredential(await this.secrets.open(row.sealed, this.context(providerId)));
  }

  async list(): Promise<readonly CredentialInfo[]> {
    return (await this.database.piCredentialTypes(this.agentAccountId)).map(
      ({ providerId, type }) => ({ providerId, type }),
    );
  }

  modify(
    providerId: string,
    update: (current: Credential | undefined) => Promise<Credential | undefined>,
  ): Promise<Credential | undefined> {
    return this.serialized(providerId, async () => {
      const current = await this.read(providerId);
      const next = await update(current);

      if (next === undefined) return current;

      const sealed = await this.secrets.seal(encodeCredential(next), this.context(providerId));

      if (
        !(await this.database.savePiCredential({
          agentAccountId: this.agentAccountId,
          providerId,
          type: next.type,
          sealed,
        }))
      )
        throw new Error("This Pi account no longer exists.");

      log.info({
        action: "pi_credential_saved",
        agentAccountId: this.agentAccountId,
        providerId,
        type: next.type,
      });

      return next;
    });
  }

  delete(providerId: string): Promise<void> {
    return this.serialized(providerId, async () => {
      await this.database.deletePiCredential(this.agentAccountId, providerId);
      log.info({
        action: "pi_credential_deleted",
        agentAccountId: this.agentAccountId,
        providerId,
      });
    });
  }

  private context(providerId: string): string {
    return `pi-credential:${this.agentAccountId}:${providerId}`;
  }

  // SAFETY: CredentialStore requires one writer per provider; OAuth refresh runs inside modify, so two requests never rotate the same token twice.
  private serialized<A>(providerId: string, task: () => Promise<A>): Promise<A> {
    const previous = this.operations.get(providerId) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );

    this.operations.set(providerId, settled);
    void settled.then(() => {
      if (this.operations.get(providerId) === settled) this.operations.delete(providerId);
    });

    return run;
  }
}

export interface PiRuntimeOptions {
  readonly dataDirectory: string;
  readonly database: PiCredentialDatabase;
  readonly secrets: SecretStore;
  readonly nativeProviders?: ReadonlyArray<Provider>;
  readonly mcp?: PiMcpHost;
  readonly extensions?: PiExtensionsHost;
}

// SAFETY: structural host (satisfied by the daemon's PiExtensions service) so the runtime never imports the service that imports it.
export interface PiExtensionsHost {
  readonly disabledPatterns: () => Promise<readonly string[]>;
}

export interface PiSessionOpen {
  readonly session: AgentSession;
  // SAFETY: bindExtensions is what emits session_start, and an extension dialog or a slow MCP connection during it must not block opening the session, or the event stream that carries the dialog to the user would never start; callers await `bound` before the first prompt instead. It never rejects: failures arrive through notify.
  readonly bound: Promise<void>;
}

export interface PiSessionRequest {
  readonly cwd: string;
  readonly resume: string | null;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly systemPrompt?: string;
  readonly tools?: readonly string[];
  readonly model: PiModel | undefined;
  readonly thinkingLevel: PiThinkingLevel | undefined;
  readonly extension: PiExtension;
  readonly customTools: readonly PiTool[];
  readonly appendSystemPrompt?: string;
  readonly mcp?: McpScope;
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

export class PiAccountRuntime {
  private modelRuntime: Promise<ModelRuntime> | undefined;
  private discovery: PiModelDiscovery | undefined;

  constructor(
    private readonly runtime: PiRuntime,
    readonly agentAccountId: string,
  ) {}

  // SAFETY: catalogs come from Pi's bundled data, the optional models.json and Chef's discovered models; allowModelNetwork stays off so opening the runtime never reaches the network.
  models(): Promise<ModelRuntime> {
    this.modelRuntime ??= this.createModelRuntime().catch((cause: unknown) => {
      this.modelRuntime = undefined;

      throw cause;
    });

    return this.modelRuntime;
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
    return (await this.availableModels()).find(
      (model) => model.provider === provider && model.id === id,
    );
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
    const { piAgentModel } = await import("./PiAccounts");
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
    const { agentDir, sessionDir, skillsDir } = this.runtime.paths;

    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    await mkdir(sessionDir, { recursive: true, mode: 0o700 });

    const mcp =
      request.mcp && this.runtime.mcp ? await this.runtime.mcp.session(request.mcp) : undefined;

    const mcpExtensions =
      mcp && (mcp.config.servers.length > 0 || mcp.config.errors.length > 0)
        ? await piMcpExtensions(sdk, mcp, request.environment)
        : [];

    // SAFETY: project trust stays off, so no workspace .pi extension, setting, skill, prompt, theme or SYSTEM.md ever loads; when the caller opts into extensions, Pi's own discovery loads what the user dropped into Chef's agent directory (files, folder indexes, package.json manifests), minus Chef's disabled entries injected as Pi's native "-path" overrides, which filter them before any code runs. The only skills are the ones Chef installed in its own skills directory, passed as an explicit path (noSkills only drops discovered paths).
    const disabled = request.extensions
      ? await (this.runtime.extensions?.disabledPatterns() ?? [])
      : [];

    const settingsManager = sdk.SettingsManager.inMemory(
      disabled.length > 0 ? { ...chefSettings, extensions: [...disabled] } : chefSettings,
      { projectTrusted: false },
    );

    const resourceLoader = new sdk.DefaultResourceLoader({
      cwd: request.cwd,
      agentDir,
      settingsManager,
      extensionFactories: [{ name: "chef", factory: request.extension }, ...mcpExtensions],
      additionalExtensionPaths: [anthropicAuthExtensionPath],
      noExtensions: !request.extensions,
      noSkills: true,
      additionalSkillPaths: [skillsDir],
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

    return { session, bound };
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

    for (const provider of this.runtime.nativeProviders)
      modelRuntime.registerNativeProvider(provider);

    // SAFETY: registration refreshes in the background; wait for it offline so the first availability read already sees these providers.
    await modelRuntime.refresh({ allowNetwork: false });
    this.discovery = discovery;

    return modelRuntime;
  }
}

// SAFETY: everything that loads the SDK (a runtime, or MCP checks and sign-ins that run without one) opens the daemon's Pi directory first, so whichever comes first claims the agent directory.
export const openPiDirectory = (dataDirectory: string) => {
  const root = join(dataDirectory, "pi");
  const agentDir = join(root, "agent");

  claimAgentDirectory(agentDir);

  return { root, agentDir };
};

export class PiRuntime {
  readonly paths: {
    readonly root: string;
    readonly agentDir: string;
    readonly sessionDir: string;
    readonly modelsPath: string;
    readonly discoveredModelsPath: string;
    readonly skillsDir: string;
  };

  readonly nativeProviders: ReadonlyArray<Provider>;
  readonly mcp: PiMcpHost | undefined;
  readonly extensions: PiExtensionsHost | undefined;
  private readonly accounts = new Map<string, PiAccountRuntime>();

  constructor(private readonly options: PiRuntimeOptions) {
    const { root, agentDir } = openPiDirectory(options.dataDirectory);

    this.paths = {
      root,
      agentDir,
      sessionDir: join(root, "sessions"),
      modelsPath: join(root, "models.json"),
      discoveredModelsPath: join(root, "discovered-models.json"),
      skillsDir: skillLocation(options.dataDirectory).directory,
    };

    this.nativeProviders = options.nativeProviders ?? [];
    this.mcp = options.mcp;
    this.extensions = options.extensions;
  }

  // SAFETY: Pi keeps one account, so the daemon holds one model runtime; it is created on first use and kept for the daemon's life.
  account(agentAccountId: string): PiAccountRuntime {
    let account = this.accounts.get(agentAccountId);

    if (!account) {
      account = new PiAccountRuntime(this, agentAccountId);
      this.accounts.set(agentAccountId, account);
    }

    return account;
  }

  credentials(agentAccountId: string): CredentialStore {
    return new ChefCredentialStore(this.options.database, this.options.secrets, agentAccountId);
  }

  // SAFETY: a resume token is a session file in Chef's own session directory; anything else (a Pi CLI session in ~/.pi) is refused, never opened.
  sessionFile(token: string): string {
    const file = resolve(this.paths.sessionDir, token);
    const inside = relative(this.paths.sessionDir, file);

    if (!inside || inside.startsWith("..") || isAbsolute(inside))
      throw new PiUnavailableError(
        "This Pi conversation was saved outside Chef, so Chef can't continue it. Start a new Thread.",
      );

    return file;
  }
}
