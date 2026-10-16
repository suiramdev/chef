import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm, rmdir, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

import { AgentAccountDisabledError, type Database } from "@chef/database";
import {
  AgentAccount,
  type AgentAccountModels,
  type AgentAccountSettings,
  type AgentAccountStatus,
  type AgentAccountUsage,
  type EffortLevel,
} from "@chef/domain";
import { Effect, Either, Match, Option, Schema } from "effect";
import { log } from "evlog";

import { readClaudeModels, readClaudeUsage } from "./claude";
import { attempt, hasErrorCode, runPromise } from "./errors";
import { discoverHarness, installationDirectories, type DiscoveredHarness } from "./harnesses";

const execute = promisify(execFile);

const profileSelectors = [
  "CLAUDE_CONFIG_DIR",
  "ANTHROPIC_CONFIG_DIR",
  "CLAUDE_SECURESTORAGE_CONFIG_DIR",
] as const;

const providerSelectors = [
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDE_CODE_USE_ANTHROPIC_AWS",
  "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
  "CLAUDE_CODE_USE_MANTLE",
  "CLAUDE_CODE_USE_GATEWAY",
] as const;

const inheritedClaudeSources = [
  "CLAUDE_SECURESTORAGE_CONFIG_DIR",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_REFRESH_TOKEN",
  "CLAUDE_CODE_OAUTH_SCOPES",
  "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR",
  "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
  "CLAUDE_CODE_GATEWAY_TOKEN_FILE_DESCRIPTOR",
  "CCR_OAUTH_TOKEN_FILE",
  "CLAUDE_BG_AUTH_SNAPSHOT_PATH",
  "CLAUDE_CODE_HOST_CREDS_FILE",
  "CLAUDE_CODE_HOST_AUTH_ENV_VAR",
  "CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST",
  "CLAUDE_CODE_SIMPLE",
  "ANTHROPIC_CUSTOM_HEADERS",
  "ANTHROPIC_AWS_API_KEY",
  "ANTHROPIC_FOUNDRY_API_KEY",
  "ANTHROPIC_FOUNDRY_AUTH_TOKEN",
  "AWS_BEARER_TOKEN_BEDROCK",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_UNIX_SOCKET",
  "ANTHROPIC_AWS_BASE_URL",
  "ANTHROPIC_BEDROCK_BASE_URL",
  "ANTHROPIC_BEDROCK_MANTLE_BASE_URL",
  "ANTHROPIC_VERTEX_BASE_URL",
  "ANTHROPIC_FOUNDRY_BASE_URL",
  "ANTHROPIC_FOUNDRY_RESOURCE",
  "ANTHROPIC_GOOGLE_CLOUD_BASE_URL",
  ...providerSelectors,
  "ANTHROPIC_PROFILE",
  "ANTHROPIC_FEDERATION_RULE_ID",
  "ANTHROPIC_ORGANIZATION_ID",
  "ANTHROPIC_SERVICE_ACCOUNT_ID",
  "ANTHROPIC_WORKSPACE_ID",
  "ANTHROPIC_IDENTITY_TOKEN",
  "ANTHROPIC_IDENTITY_TOKEN_FILE",
  "CLAUDE_CODE_FEDERATION_CACHE_DIR",
] as const;

const nativeSourceKeys = new Set<string>([...profileSelectors, ...inheritedClaudeSources]);

function nativeSources(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (process.platform !== "win32") return environment;

  const sources: NodeJS.ProcessEnv = {};

  for (const key of Object.keys(environment).sort()) {
    const name = key.toUpperCase();

    if (nativeSourceKeys.has(name) && !Object.hasOwn(sources, name))
      sources[name] = environment[key];
  }

  return sources;
}

const missingProfileMessage =
  "This account's configuration directory is missing or was redirected. Restore it before continuing.";

const duplicateNameMessage = "An account with this name already exists for Claude Code.";

const subscriptionRequiredMessage =
  "This profile uses a different authentication method. Sign in with a Claude subscription to use it.";

const Authentication = Schema.Struct({
  loggedIn: Schema.Boolean,
  authMethod: Schema.optional(Schema.NullOr(Schema.String)),
  email: Schema.optional(Schema.NullOr(Schema.String)),
  subscriptionType: Schema.optional(
    Schema.NullOr(Schema.String).annotations({ decodingFallback: () => Effect.succeed(null) }),
  ),
  apiProvider: Schema.optional(Schema.String),
});

const AuthFailureOutput = Schema.Struct({ stdout: Schema.String });

export class AgentAccountError extends Error {
  readonly field = "account";
}

export interface ResolvedAgentAccount {
  account: AgentAccount;
  executable: string;
  environment: Readonly<Record<string, string | undefined>>;
  launchArguments: readonly string[];
  autoCompactWindow: number | null;
  defaultModel: string | null;
  defaultEffort: EffortLevel | null;
  titleModel: string | null;
}

function nativeBoolean(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();

  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function environmentAuthKind(
  environment: Readonly<Record<string, string | undefined>>,
): AgentAccountStatus["authKind"] | undefined {
  if (
    providerSelectors.some((key) => nativeBoolean(environment[key])) ||
    nativeBoolean(environment.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST) ||
    Boolean(environment.ANTHROPIC_AUTH_TOKEN) ||
    Boolean(environment.ANTHROPIC_UNIX_SOCKET) ||
    Boolean(environment.CLAUDE_CODE_GATEWAY_TOKEN_FILE_DESCRIPTOR) ||
    Boolean(environment.CLAUDE_CODE_HOST_CREDS_FILE) ||
    Boolean(environment.CLAUDE_CODE_HOST_AUTH_ENV_VAR) ||
    (environment.ANTHROPIC_CUSTOM_HEADERS ?? "")
      .split(/\r?\n/)
      .some((header) =>
        ["authorization", "x-api-key", "host", "anthropic-workspace-id"].includes(
          header.slice(0, header.indexOf(":")).trim().toLowerCase(),
        ),
      )
  )
    return "other";

  if (environment.ANTHROPIC_API_KEY || environment.CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR)
    return "api-key";

  if (environment.ANTHROPIC_CUSTOM_HEADERS) return "unknown";
  return undefined;
}

export class AgentAccountManager {
  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
  ) {}

  async create(harnessId: AgentAccount["harnessId"], name: string): Promise<string> {
    const account = await this.prepare(harnessId, name);

    await this.register(account).catch(async (cause: unknown) => {
      await this.discard(account);

      throw cause;
    });

    return account.id;
  }

  async prepare(harnessId: AgentAccount["harnessId"], name: string): Promise<AgentAccount> {
    if (harnessId !== "claude")
      throw new AgentAccountError("Additional accounts currently support Claude Code only.");

    const validatedName = Schema.decodeUnknownOption(AgentAccount.fields.name)(name.trim());

    if (Option.isNone(validatedName))
      throw new AgentAccountError("Use a nonblank account name of at most 64 characters.");

    if (
      (await this.database.snapshot()).agentAccounts.some(
        (account) => account.harnessId === harnessId && account.name === validatedName.value,
      )
    )
      throw new AgentAccountError(duplicateNameMessage);

    const id = randomUUID();
    const acquired: string[] = [];
    const root = join(this.dataDirectory, "agent-accounts");

    return runPromise(
      Effect.gen(function* () {
        yield* attempt(() => mkdir(root, { recursive: true, mode: 0o700 }));
        const directory = join(yield* attempt(() => realpath(root)), id);
        yield* attempt(() => mkdir(directory, { mode: 0o700 }));
        acquired.push(directory);
        const anthropicDirectory = join(directory, "anthropic");
        yield* attempt(() => mkdir(anthropicDirectory, { mode: 0o700 }));
        acquired.push(anthropicDirectory);

        return yield* Schema.decodeUnknown(AgentAccount)({
          id,
          harnessId,
          name: validatedName.value,
          enabled: true,
          configDirectory: yield* attempt(() => realpath(directory)),
        });
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.gen(function* () {
            for (const directory of acquired.reverse())
              yield* attempt(() => rmdir(directory)).pipe(
                Effect.catchAll((cleanupCause) =>
                  hasErrorCode(cleanupCause, "ENOTEMPTY") || hasErrorCode(cleanupCause, "ENOENT")
                    ? Effect.void
                    : Effect.fail(
                        new AggregateError(
                          [cause, cleanupCause],
                          "Account creation failed and its empty directory could not be released.",
                        ),
                      ),
                ),
              );

            return yield* Effect.fail(cause);
          }),
        ),
      ),
    );
  }

  async register(account: AgentAccount): Promise<void> {
    if (!(await this.database.createAgentAccount(account)))
      throw new AgentAccountError(duplicateNameMessage);
  }

  async discard(account: AgentAccount): Promise<void> {
    const directory = account.configDirectory;
    const root = await realpath(join(this.dataDirectory, "agent-accounts"));

    // SAFETY: only delete the exclusively acquired, unregistered `<root>/<id>` directory.
    if (
      directory !== join(root, account.id) ||
      (await this.database.snapshot()).agentAccounts.some((item) => item.id === account.id)
    )
      return;

    await rm(directory, { recursive: true, force: true });
  }

  async rename(id: string, name: string): Promise<void> {
    if (!(await this.database.renameAgentAccount(id, name.trim())))
      throw new AgentAccountError("This account is missing or its name is already in use.");
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    if (!(await this.database.setAgentAccountEnabled(id, enabled)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setRuntime(
    runtime: Omit<AgentAccountSettings, "models" | "defaultModel" | "defaultEffort" | "titleModel">,
  ): Promise<void> {
    if (!(await this.database.setAgentAccountRuntime(runtime)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setDefault(id: string, model: string | null, effort: EffortLevel | null): Promise<void> {
    if (!(await this.database.setAgentAccountDefault(id, model, effort)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setTitleModel(id: string, model: string | null): Promise<void> {
    if (!(await this.database.setAgentAccountTitleModel(id, model)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setModels(id: string, models: AgentAccountSettings["models"]): Promise<void> {
    if (new Set(models.map((model) => model.id)).size !== models.length)
      throw new AgentAccountError(
        "Each model can be listed only once. Remove the duplicate model ID.",
      );

    if (!(await this.database.setAgentAccountModels(id, models)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async remove(id: string): Promise<void> {
    if (!(await this.database.removeAgentAccount(id)))
      throw new AgentAccountError(
        "This account is a default profile or is used by a Thread and cannot be removed.",
      );
  }

  async account(id: string): Promise<AgentAccount> {
    const account = (await this.database.snapshot()).agentAccounts.find((item) => item.id === id);

    if (!account) throw new AgentAccountError("This agent account no longer exists.");
    if (account.configDirectory !== null && account.harnessId !== "claude")
      throw new AgentAccountError("Additional accounts currently support Claude Code only.");

    return account;
  }

  private async environment(
    account: AgentAccount,
    inherited: NodeJS.ProcessEnv,
  ): Promise<NodeJS.ProcessEnv> {
    for (const key of Object.keys(inherited))
      if ((process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"))
        delete inherited[key];

    if (account.configDirectory === null) return inherited;

    const directory = account.configDirectory;
    const anthropicDirectory = join(directory, "anthropic");
    const intact = await Promise.all([
      realpath(directory),
      realpath(anthropicDirectory),
      stat(directory),
      stat(anthropicDirectory),
    ]).catch(() => null);

    if (
      !intact ||
      intact[0] !== directory ||
      intact[1] !== anthropicDirectory ||
      !intact[2].isDirectory() ||
      !intact[3].isDirectory()
    )
      throw new AgentAccountError(missingProfileMessage);

    for (const key of Object.keys(inherited)) {
      const name = process.platform === "win32" ? key.toUpperCase() : key;

      if (nativeSourceKeys.has(name)) delete inherited[key];
    }

    inherited.CLAUDE_CONFIG_DIR = directory;
    inherited.ANTHROPIC_CONFIG_DIR = anthropicDirectory;

    return inherited;
  }

  private async discover(
    account: AgentAccount,
    environment: NodeJS.ProcessEnv,
    binaryPath?: string | null,
  ): Promise<DiscoveredHarness> {
    return discoverHarness(
      account.harnessId,
      environment,
      binaryPath === undefined
        ? (await this.database.agentAccountSettings(account.id)).binaryPath
        : binaryPath,
    );
  }

  async resolve(id: string): Promise<ResolvedAgentAccount> {
    const inherited = { ...process.env };
    const account = await this.account(id);

    if (!account.enabled) throw new AgentAccountDisabledError();

    const environment = await this.environment(account, inherited);
    const settings = await this.database.agentAccountSettings(account.id);
    const harness = await this.discover(account, environment, settings.binaryPath);

    if (!harness.available || !harness.executable)
      throw new AgentAccountError(harness.message ?? "This agent account is unavailable.");

    if (account.configDirectory !== null) {
      const status = await this.inspect(account, environment, harness);

      if (status.authentication !== "ready" || status.authKind !== "subscription")
        throw new AgentAccountError(status.message ?? subscriptionRequiredMessage);
    }

    return {
      account,
      executable: harness.executable,
      environment,
      launchArguments: settings.launchArguments,
      autoCompactWindow: settings.autoCompactWindow,
      defaultModel: settings.defaultModel,
      defaultEffort: settings.defaultEffort,
      titleModel: settings.titleModel,
    };
  }

  async loginTarget(
    account: AgentAccount,
  ): Promise<{ executable: string; environment: NodeJS.ProcessEnv }> {
    if (account.harnessId !== "claude")
      throw new AgentAccountError("Sign-in is currently available for Claude Code only.");

    const environment = await this.environment(account, { ...process.env });
    const harness = await this.discover(account, environment);

    if (!harness.available || !harness.executable)
      throw new AgentAccountError(harness.message ?? "This agent account is unavailable.");

    return {
      executable: harness.executable,
      environment: {
        ...environment,
        PATH: installationDirectories(environment.PATH).join(delimiter),
        NO_COLOR: "1",
      },
    };
  }

  async status(id: string): Promise<AgentAccountStatus> {
    return this.statusOf(await this.account(id));
  }

  async statusOf(account: AgentAccount): Promise<AgentAccountStatus> {
    const inherited = { ...process.env };
    const prepared = await runPromise(
      attempt(() => this.environment(account, inherited)).pipe(Effect.either),
    );

    if (Either.isLeft(prepared)) {
      const cause = prepared.left;

      if (!(cause instanceof AgentAccountError)) throw cause;

      return {
        agentAccountId: account.id,
        available: false,
        authentication: "unknown",
        authKind: "unknown",
        identity: null,
        subscriptionType: null,
        version: null,
        message: cause.message,
      };
    }

    const environment = prepared.right;

    const harness = await this.discover(account, environment);

    return this.inspect(account, environment, harness);
  }

  async usage(id: string, signal: AbortSignal): Promise<AgentAccountUsage> {
    signal.throwIfAborted();
    const account = await this.account(id);
    const notApplicable: AgentAccountUsage = {
      agentAccountId: id,
      status: "not-applicable",
      subscriptionType: null,
      windows: [],
      message: "Subscription quota is not reported for this authentication method.",
    };

    if (account.harnessId !== "claude") return notApplicable;
    const environment = await this.environment(account, { ...process.env });
    const harness = await this.discover(account, environment);
    const status = await this.inspect(account, environment, harness);
    signal.throwIfAborted();

    if (!harness?.executable || !status.available || status.authentication !== "ready")
      return {
        ...notApplicable,
        status: "unavailable",
        message: "Connect this profile, then refresh providers to see its quota.",
      };

    if (status.authKind !== "subscription") return notApplicable;
    const usage = await readClaudeUsage(
      harness.executable,
      environment,
      this.dataDirectory,
      signal,
    );

    return { agentAccountId: id, ...usage };
  }

  async models(agentAccountId: string, signal: AbortSignal): Promise<AgentAccountModels> {
    const started = Date.now();
    const unavailable = (message: string): AgentAccountModels => ({
      agentAccountId,
      status: "unavailable",
      models: [],
      defaultModel: null,
      message,
    });

    const catalog = await runPromise(
      attempt(async (): Promise<AgentAccountModels> => {
        const account = await this.account(agentAccountId);

        if (account.harnessId !== "claude") return unavailable("Codex runs are not supported yet.");

        const environment = await this.environment(account, { ...process.env });
        const harness = await this.discover(account, environment);

        if (!harness.available || !harness.executable)
          return unavailable(harness.message ?? "Claude Code is unavailable.");

        const reported = await readClaudeModels(
          harness.executable,
          environment,
          this.dataDirectory,
          signal,
        );

        return reported
          ? { agentAccountId, status: "available", ...reported, message: null }
          : unavailable(
              "Claude Code didn't report its models. Update it or check its sign-in, then refresh.",
            );
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.succeed(
            unavailable(
              cause instanceof AgentAccountError
                ? cause.message
                : "Chef couldn't read the models of this account.",
            ),
          ),
        ),
      ),
    );

    log.info({
      action: "agent_account_models_read",
      agentAccountId,
      status: catalog.status,
      models: catalog.models.length,
      durationMs: Date.now() - started,
    });

    return catalog;
  }

  private async inspect(
    account: AgentAccount,
    environment: NodeJS.ProcessEnv,
    harness: DiscoveredHarness | undefined,
  ): Promise<AgentAccountStatus> {
    const sources = nativeSources(environment);
    let authentication: AgentAccountStatus["authentication"] = "unknown";
    let authKind: AgentAccountStatus["authKind"] = "unknown";
    let identity: string | null = null;
    let subscriptionType: string | null = null;
    let message: AgentAccountStatus["message"] =
      harness?.message ?? "This agent account is unavailable.";

    if (account.harnessId === "claude" && harness?.executable) {
      const override = environmentAuthKind(sources);
      const output = await runPromise(
        attempt(() =>
          execute(harness.executable!, ["auth", "status"], {
            env: {
              ...environment,
              PATH: installationDirectories(environment.PATH).join(delimiter),
              NO_COLOR: "1",
            },
            timeout: 10000,
            maxBuffer: 64 * 1024,
          }),
        ).pipe(
          Effect.map((result) => result.stdout),
          Effect.catchAll((cause) => {
            const failure = Schema.decodeUnknownOption(AuthFailureOutput)(cause);

            return Effect.succeed(Option.isSome(failure) ? failure.value.stdout : "");
          }),
        ),
      );

      const result = Schema.decodeUnknownOption(Schema.parseJson(Authentication))(output);

      if (Option.isSome(result)) {
        authentication = result.value.loggedIn ? "ready" : "required";
        authKind =
          result.value.loggedIn && result.value.authMethod === "claude.ai"
            ? "subscription"
            : result.value.loggedIn && result.value.authMethod === "api_key"
              ? "api-key"
              : "unknown";
      }

      const otherProvider =
        Option.isSome(result) &&
        result.value.apiProvider !== undefined &&
        result.value.apiProvider !== "firstParty";

      authKind = otherProvider ? "other" : (override ?? authKind);

      if (authentication === "ready" && authKind === "subscription" && Option.isSome(result)) {
        identity = result.value.email ?? null;
        subscriptionType = result.value.subscriptionType ?? null;
      }

      message = Match.value(authentication).pipe(
        Match.when(
          "required",
          () =>
            "Native authentication is required. Sign in to this profile, or check its native settings, then refresh providers.",
        ),
        Match.when(
          "unknown",
          () => "Native authentication could not be verified. Billing unverified.",
        ),
        Match.orElse(() =>
          Match.value(authKind).pipe(
            Match.when("api-key", () => "API key authentication; API billing applies."),
            Match.when("subscription", () => null),
            Match.orElse(() => "Billing unverified."),
          ),
        ),
      );

      if (
        account.configDirectory !== null &&
        authentication === "ready" &&
        authKind !== "subscription"
      )
        message = subscriptionRequiredMessage;
    }

    return {
      agentAccountId: account.id,
      available: harness?.available ?? false,
      authentication,
      authKind,
      identity,
      subscriptionType,
      version: harness?.version ?? null,
      message,
    };
  }
}
