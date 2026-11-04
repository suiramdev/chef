import { mkdir } from "node:fs/promises";
import { delimiter, join, relative, resolve, isAbsolute } from "node:path";

import type { Database } from "@chef/database";
import type {
  Api,
  Credential,
  CredentialInfo,
  CredentialStore,
  ImageContent,
  Model,
  ModelsSimpleStreamOptions,
  Provider,
  ProviderHeaders,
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
import {
  chefMcpNotice,
  mcpToolPatterns,
  piMcpExtensions,
  type McpScope,
  type PiMcpHost,
} from "./PiMcp";
import {
  anthropicMessagesApi,
  anthropicProviderId,
  assertCredentialAllowed,
  assertProviderLoginAllowed,
  carriesClaudeSubscription,
  claudeSubscriptionMessage,
  PiProviderPolicyError,
  withoutClaudeSubscription,
} from "./PiProviderPolicy";

type PiSdk = typeof PiSdkModule;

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

type RequestAuth = Pick<ModelsSimpleStreamOptions, "apiKey" | "env" | "signal" | "headers">;

async function assertNoClaudeSubscription(
  models: ModelRuntime,
  model: PiModel,
  options: RequestAuth | undefined,
  headers: ProviderHeaders | undefined,
): Promise<void> {
  const resolved = await models.getAuth(model, {
    apiKey: options?.apiKey,
    env: options?.env,
    signal: options?.signal,
  });

  if (
    carriesClaudeSubscription([
      options?.apiKey,
      resolved?.auth.apiKey,
      ...Object.values(resolved?.auth.headers ?? {}),
      ...Object.values(options?.headers ?? {}),
      ...Object.values(headers ?? {}),
      ...Object.values(model.headers ?? {}),
    ])
  )
    throw new PiProviderPolicyError(claudeSubscriptionMessage);
}

type GuardedOptions = RequestAuth & Pick<ModelsSimpleStreamOptions, "transformHeaders">;

function guardedOptions<O extends GuardedOptions>(
  models: ModelRuntime,
  model: PiModel,
  options: O | undefined,
): O | undefined {
  if (model.api !== anthropicMessagesApi) return options;

  return Object.assign({}, options, {
    transformHeaders: async (headers: ProviderHeaders): Promise<ProviderHeaders> => {
      const transformed = (await options?.transformHeaders?.(headers)) ?? headers;

      await assertNoClaudeSubscription(models, model, options, transformed);

      return transformed;
    },
  });
}

// SAFETY: every request Pi sends (turns, compaction, cache warming, extension calls) goes through the runtime's stream methods, whose transformHeaders runs after Pi resolves the request's key and headers and before anything is sent; a refusal there fails the request inside Pi's own stream, so an anthropic-messages provider from models.json never presents a Claude subscription as Claude Code.
function guardClaudeSubscription(models: ModelRuntime): void {
  const stream = models.stream.bind(models);
  const streamSimple = models.streamSimple.bind(models);

  models.stream = (model, context, options) =>
    stream(model, context, guardedOptions(models, model, options));

  models.streamSimple = (model, context, options) =>
    streamSimple(model, context, guardedOptions(models, model, options));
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

      if (next.type === "api_key") assertCredentialAllowed(next);
      else assertProviderLoginAllowed(providerId, "oauth");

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
  readonly notify?: (level: "info" | "warning" | "error", text: string) => void;
}

// SAFETY: Chef's defaults; nothing is read from Pi's settings files, and attribution headers that count as install telemetry stay off.
const chefSettings: Parameters<typeof SettingsManager.inMemory>[0] = {
  compaction: { enabled: true },
  retry: { enabled: true },
  enableInstallTelemetry: false,
  enableAnalytics: false,
};

export class PiAccountRuntime {
  private modelRuntime: Promise<ModelRuntime> | undefined;

  constructor(
    private readonly runtime: PiRuntime,
    readonly agentAccountId: string,
  ) {}

  // SAFETY: catalogs come from Pi's bundled data and the optional models.json; allowModelNetwork stays off so opening the runtime never reaches a catalog service.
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

  async availableModel(provider: string, id: string): Promise<PiModel | undefined> {
    return (await this.availableModels()).find(
      (model) => model.provider === provider && model.id === id,
    );
  }

  async createSession(request: PiSessionRequest): Promise<AgentSession> {
    const sdk = await loadPiSdk();
    const modelRuntime = await this.models();
    const { agentDir, sessionDir, skillsDir } = this.runtime.paths;

    if (request.model?.api === anthropicMessagesApi)
      await assertNoClaudeSubscription(modelRuntime, request.model, undefined, undefined);

    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    await mkdir(sessionDir, { recursive: true, mode: 0o700 });

    const mcp =
      request.mcp && this.runtime.mcp ? await this.runtime.mcp.session(request.mcp) : undefined;

    const mcpExtensions =
      mcp && (mcp.config.servers.length > 0 || mcp.config.errors.length > 0)
        ? await piMcpExtensions(sdk, mcp, request.environment)
        : [];

    // SAFETY: project trust stays off and every discovered resource kind is disabled, so no workspace or ~/.pi extension, setting, skill, prompt, theme or SYSTEM.md loads; inline extension factories still load (noExtensions only drops discovered paths), and the only skills are the ones Chef installed in its own skills directory, passed as an explicit path (noSkills only drops discovered paths).
    const settingsManager = sdk.SettingsManager.inMemory(chefSettings, { projectTrusted: false });
    const resourceLoader = new sdk.DefaultResourceLoader({
      cwd: request.cwd,
      agentDir,
      settingsManager,
      extensionFactories: [{ name: "chef", factory: request.extension }, ...mcpExtensions],
      noExtensions: true,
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
      // SAFETY: an explicit allowlist also filters custom tools, so Chef's own tools are named alongside the built-ins it keeps; bash stays only when the allowlist names it. A restricted run keeps the MCP tools of its scope, whose every call still passes Chef's approval gate.
      tools:
        request.tools === undefined
          ? undefined
          : [
              ...request.tools,
              ...request.customTools.map((tool) => tool.name),
              ...(mcpExtensions.length > 0 ? mcpToolPatterns : []),
            ],
    });

    // SAFETY: Pi's MCP extension connects its servers on session_start, which only bindExtensions emits; its startup report (config errors, failed connections, needed sign-ins) arrives through notify.
    if (mcpExtensions.length > 0)
      await session.bindExtensions({
        uiContext: {
          ...session.extensionRunner.getUIContext(),
          notify: (message, type) => request.notify?.(type ?? "info", chefMcpNotice(message)),
        },
      });

    return session;
  }

  private async createModelRuntime(): Promise<ModelRuntime> {
    const sdk = await loadPiSdk();
    const { modelsPath } = this.runtime.paths;

    await mkdir(this.runtime.paths.root, { recursive: true, mode: 0o700 });

    const modelRuntime = await sdk.ModelRuntime.create({
      credentials: this.runtime.credentials(this.agentAccountId),
      modelsPath,
      allowModelNetwork: false,
    });

    guardClaudeSubscription(modelRuntime);

    const anthropic = modelRuntime.getProvider(anthropicProviderId);

    if (anthropic) modelRuntime.registerNativeProvider(withoutClaudeSubscription(anthropic));

    for (const provider of this.runtime.nativeProviders)
      modelRuntime.registerNativeProvider(provider);

    // SAFETY: registration refreshes in the background; wait for it offline so the first availability read already sees these providers.
    await modelRuntime.refresh({ allowNetwork: false });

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
    readonly skillsDir: string;
  };

  readonly nativeProviders: ReadonlyArray<Provider>;
  readonly mcp: PiMcpHost | undefined;
  private readonly accounts = new Map<string, PiAccountRuntime>();

  constructor(private readonly options: PiRuntimeOptions) {
    const { root, agentDir } = openPiDirectory(options.dataDirectory);

    this.paths = {
      root,
      agentDir,
      sessionDir: join(root, "sessions"),
      modelsPath: join(root, "models.json"),
      skillsDir: skillLocation(options.dataDirectory).directory,
    };

    this.nativeProviders = options.nativeProviders ?? [];
    this.mcp = options.mcp;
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
