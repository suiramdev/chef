import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";

import { AgentAccountDisabledError, type Database } from "@chef/database";
import {
  AgentAccount,
  type AgentAccountModels,
  type AgentAccountSettings,
  type AgentAccountStatus,
  type AgentAccountUsage,
  type CustomAcpAgent,
  type EffortLevel,
  type StoredCustomAcpAgent,
} from "@chef/domain";
import type { SnapshotAgentAccount } from "@chef/protocol";
import { Effect, Result, Option, Schema } from "effect";
import { log } from "evlog";

import {
  customAcpAgentDriver,
  summarizeCustomAcpAgent,
  validateCustomAcpAgent,
  type CustomAcpAgentInput,
} from "./engines/acp/CustomAcpAgent";
import type { EngineDriver, EngineLoginTarget } from "./engines/Engine";
import {
  detectUnsupportedEngine,
  harnessName,
  unverifiedAccountStatus,
  type DetectedEngine,
} from "./engines/EngineDetect";
import { EngineRegistry } from "./engines/EngineRegistry";
import { attempt, hasErrorCode, runPromise } from "./errors";
import { withoutGitEnvironment } from "./processes";
import {
  SecretKeyUnavailableError,
  SecretStore,
  type SecretStoreBackend,
  SecretUnreadableError,
} from "./secrets";

const missingProfileMessage =
  "This account's configuration directory is missing or was redirected. Restore it before continuing.";

const additionalAccountsMessage = (harnessId: AgentAccount["harnessId"]) =>
  `${EngineRegistry.displayName(harnessId)} doesn't support additional accounts yet.`;

const duplicateNameMessage = (harnessId: AgentAccount["harnessId"]) =>
  harnessId === "custom-acp"
    ? "A custom ACP agent with this name already exists."
    : `An account with this name already exists for ${EngineRegistry.displayName(harnessId)}.`;

const unreadableCustomAgentMessage =
  "This custom ACP agent's launch definition can't be read. Remove the agent and add it again.";

const unreadableSecretMessage = (key: string) =>
  `Chef can't decrypt the saved value of ${key}. Edit the agent and enter its environment values again.`;

const secretKeyUnavailableMessage =
  "Chef can't reach the key that encrypts custom ACP agent environment values. Unlock or restore the OS keychain, or the secret.key file in Chef's data directory, then try again.";

// SAFETY: binds a sealed value to its agent and variable, so a value copied to another agent or variable doesn't open.
const secretContext = (agentAccountId: string, key: string) =>
  `custom-acp:${agentAccountId}:${key}`;

export class AgentAccountError extends Error {
  readonly field = "account";
}

// SAFETY: a custom agent reaches the renderer as its command, arguments and env names only; env values stay in the daemon.
export function snapshotAgentAccount(
  account: AgentAccount,
  customAgents: ReadonlyMap<string, StoredCustomAcpAgent> = new Map(),
): SnapshotAgentAccount {
  const capabilities = EngineRegistry.find(account.harnessId)?.capabilities;
  const customAgent = customAgents.get(account.id);

  const snapshot: SnapshotAgentAccount = capabilities ? { ...account, capabilities } : account;

  return customAgent
    ? { ...snapshot, customAgent: summarizeCustomAcpAgent(customAgent) }
    : snapshot;
}

export interface CustomAcpAgentUpdate extends Omit<CustomAcpAgentInput, "env"> {
  // SAFETY: null keeps the saved value, so the renderer never needs a saved secret back.
  readonly env: Readonly<Record<string, string | null>>;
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

export class AgentAccountManager {
  private readonly secrets: SecretStore;

  // SAFETY: callers that don't pick a secret store (tests, tools) get a key file in their own data directory and never reach the OS keychain.
  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    secretBackend: SecretStoreBackend = "file",
  ) {
    this.secrets = new SecretStore({
      directory: dataDirectory,
      backend: secretBackend,
      hasSealedSecrets: async () =>
        [...(await database.customAcpAgents()).values()].some(
          (agent) => Object.keys(agent.env).length > 0,
        ),
    });
  }

  // SAFETY: definitions saved before encryption are sealed once the key is reachable; a failure leaves them unreadable to runs and is retried at the next start.
  async sealPlaintextCustomAgents(): Promise<number> {
    let sealed = 0;

    for (const [id, agent] of await this.database.plaintextCustomAcpAgents()) {
      if (await this.database.sealCustomAcpAgent(id, await this.seal(id, agent))) sealed += 1;
    }

    return sealed;
  }

  private async seal(id: string, agent: CustomAcpAgent): Promise<StoredCustomAcpAgent> {
    const env: Record<string, string> = {};

    for (const [key, value] of Object.entries(agent.env))
      env[key] = await this.secrets
        .seal(value, secretContext(id, key))
        .catch(rethrowSecretFailure(key));

    return { command: agent.command, args: agent.args, env };
  }

  private async open(id: string, agent: StoredCustomAcpAgent): Promise<CustomAcpAgent> {
    const env: Record<string, string> = {};

    for (const [key, value] of Object.entries(agent.env))
      env[key] = await this.secrets
        .open(value, secretContext(id, key))
        .catch(rethrowSecretFailure(key));

    return { command: agent.command, args: agent.args, env };
  }

  async create(harnessId: AgentAccount["harnessId"], name: string): Promise<string> {
    const account = await this.prepare(harnessId, name);

    await this.register(account).catch(async (cause: unknown) => {
      await this.discard(account);

      throw cause;
    });

    return account.id;
  }

  async createCustom(name: string, input: CustomAcpAgentInput): Promise<string> {
    const validatedName = Schema.decodeUnknownOption(AgentAccount.fields.name)(name.trim());

    if (Option.isNone(validatedName))
      throw new AgentAccountError("Use a nonblank agent name of at most 64 characters.");

    const agent = validateCustomAcpAgent(input);

    if (Result.isFailure(agent)) throw new AgentAccountError(agent.failure);

    const account = Schema.decodeUnknownSync(AgentAccount)({
      id: randomUUID(),
      harnessId: "custom-acp",
      name: validatedName.value,
      enabled: true,
      configDirectory: null,
    });

    const sealed = await this.seal(account.id, agent.success);

    if (!(await this.database.createAgentAccount(account, sealed)))
      throw new AgentAccountError(duplicateNameMessage("custom-acp"));

    log.info({ action: "custom_acp_agent_created", agentAccountId: account.id });

    return account.id;
  }

  async updateCustom(id: string, name: string, input: CustomAcpAgentUpdate): Promise<void> {
    if (Option.isNone(Schema.decodeUnknownOption(AgentAccount.fields.name)(name.trim())))
      throw new AgentAccountError("Use a nonblank agent name of at most 64 characters.");

    const saved = (await this.database.customAcpAgents()).get(id);

    if (!saved) throw new AgentAccountError("This custom ACP agent no longer exists.");

    const fresh: Record<string, string> = {};
    const kept: Record<string, string> = {};

    for (const [key, value] of Object.entries(input.env)) {
      if (value !== null) fresh[key] = value;
      else if (Object.hasOwn(saved.env, key)) kept[key] = saved.env[key]!;
      else throw new AgentAccountError(`Enter a value for ${key}.`);
    }

    // SAFETY: kept values stay sealed as saved; their names are validated under an empty placeholder, which passes every value check.
    const agent = validateCustomAcpAgent({
      ...input,
      env: { ...Object.fromEntries(Object.keys(kept).map((key) => [key, ""])), ...fresh },
    });

    if (Result.isFailure(agent)) throw new AgentAccountError(agent.failure);

    const sealed = await this.seal(id, { ...agent.success, env: fresh });
    const definition = { ...sealed, env: { ...kept, ...sealed.env } };

    if (!(await this.database.updateCustomAcpAgent(id, name, definition)))
      throw new AgentAccountError(
        "This custom ACP agent is missing or another one already uses this name.",
      );

    log.info({ action: "custom_acp_agent_updated", agentAccountId: id });
  }

  async prepare(harnessId: AgentAccount["harnessId"], name: string): Promise<AgentAccount> {
    const driver = EngineRegistry.find(harnessId);

    if (!driver) throw new AgentAccountError(additionalAccountsMessage(harnessId));

    if (harnessId === "custom-acp")
      throw new AgentAccountError("Add a custom ACP agent with its command in Provider settings.");

    const validatedName = Schema.decodeUnknownOption(AgentAccount.fields.name)(name.trim());

    if (Option.isNone(validatedName))
      throw new AgentAccountError("Use a nonblank account name of at most 64 characters.");

    const existing = (await this.database.snapshot()).agentAccounts.filter(
      (account) => account.harnessId === harnessId,
    );

    if (existing.some((account) => account.name === validatedName.value))
      throw new AgentAccountError(duplicateNameMessage(harnessId));

    // SAFETY: an engine without isolated profiles runs on its own native sign-in, so it gets exactly one account and no Chef directory.
    if (!driver.accounts.supportsProfiles) {
      if (existing.length > 0)
        throw new AgentAccountError(`${driver.displayName} is already added to Chef.`);

      return Schema.decodeUnknownSync(AgentAccount)({
        id: randomUUID(),
        harnessId,
        name: validatedName.value,
        enabled: true,
        configDirectory: null,
      });
    }

    const id = randomUUID();
    const acquired: string[] = [];
    const root = join(this.dataDirectory, "agent-accounts");

    return runPromise(
      Effect.gen(function* () {
        yield* attempt(() => mkdir(root, { recursive: true, mode: 0o700 }));
        const directory = join(yield* attempt(() => realpath(root)), id);
        yield* attempt(() => mkdir(directory, { mode: 0o700 }));
        acquired.push(directory);

        for (const name of driver.accounts.profileDirectories) {
          const profileDirectory = join(directory, name);
          yield* attempt(() => mkdir(profileDirectory, { mode: 0o700 }));
          acquired.push(profileDirectory);
        }

        return yield* Schema.decodeUnknownEffect(AgentAccount)({
          id,
          harnessId,
          name: validatedName.value,
          enabled: true,
          configDirectory: yield* attempt(() => realpath(directory)),
        });
      }).pipe(
        Effect.catch((cause) =>
          Effect.gen(function* () {
            for (const directory of acquired.reverse())
              yield* attempt(() => rmdir(directory)).pipe(
                Effect.catch((cleanupCause) =>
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
      throw new AgentAccountError(duplicateNameMessage(account.harnessId));
  }

  async discard(account: AgentAccount): Promise<void> {
    const directory = account.configDirectory;

    if (directory === null) return;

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
        "This account is a default profile or is used by a Mission and cannot be removed.",
      );
  }

  async account(id: string): Promise<AgentAccount> {
    const account = (await this.database.snapshot()).agentAccounts.find((item) => item.id === id);

    if (!account) throw new AgentAccountError("This agent account no longer exists.");
    if (
      account.configDirectory !== null &&
      !EngineRegistry.find(account.harnessId)?.accounts.supportsProfiles
    )
      throw new AgentAccountError(additionalAccountsMessage(account.harnessId));

    return account;
  }

  private async customAgent(account: AgentAccount): Promise<StoredCustomAcpAgent> {
    const agent = (await this.database.customAcpAgents()).get(account.id);

    if (!agent) throw new AgentAccountError(unreadableCustomAgentMessage);

    return agent;
  }

  // SAFETY: env values are decrypted only here, right before Chef probes or launches the agent, and never written back.
  private async openCustomAgent(account: AgentAccount): Promise<CustomAcpAgent> {
    return this.open(account.id, await this.customAgent(account));
  }

  // SAFETY: a custom agent's driver is built from its own definition, so detection, status and messages use its command and name, not the shared custom-acp driver.
  private async driver(account: AgentAccount): Promise<EngineDriver | null> {
    return account.harnessId === "custom-acp"
      ? customAcpAgentDriver(account, await this.openCustomAgent(account))
      : EngineRegistry.find(account.harnessId);
  }

  private async environment(
    account: AgentAccount,
    source: NodeJS.ProcessEnv,
  ): Promise<NodeJS.ProcessEnv> {
    const inherited = withoutGitEnvironment(source);

    if (account.harnessId === "custom-acp")
      return { ...inherited, ...(await this.openCustomAgent(account)).env };

    if (account.configDirectory === null) return inherited;

    const profile = await EngineRegistry.find(account.harnessId)?.accounts.profileEnvironment(
      account.configDirectory,
      inherited,
    );

    if (!profile) throw new AgentAccountError(missingProfileMessage);

    return profile;
  }

  private async discover(
    account: AgentAccount,
    environment: NodeJS.ProcessEnv,
    binaryPath?: string | null,
  ): Promise<DetectedEngine> {
    const configured =
      binaryPath === undefined
        ? (await this.database.agentAccountSettings(account.id)).binaryPath
        : binaryPath;

    const driver = await this.driver(account);

    return driver
      ? driver.accounts.detect(environment, configured)
      : detectUnsupportedEngine(account.harnessId, environment, configured);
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
        throw new AgentAccountError(status.message ?? "This agent account is unavailable.");
    }

    return {
      account,
      executable: harness.executable,
      environment,
      // SAFETY: runs reach the shared custom-acp driver, which launches no arguments of its own; the agent's arguments come first.
      launchArguments:
        account.harnessId === "custom-acp"
          ? [...(await this.customAgent(account)).args, ...settings.launchArguments]
          : settings.launchArguments,
      autoCompactWindow: settings.autoCompactWindow,
      defaultModel: settings.defaultModel,
      defaultEffort: settings.defaultEffort,
      titleModel: settings.titleModel,
    };
  }

  async loginTarget(account: AgentAccount): Promise<EngineLoginTarget> {
    const loginTarget = EngineRegistry.find(account.harnessId)?.accounts.loginTarget;

    if (!loginTarget)
      throw new AgentAccountError(
        `Sign-in isn't available for ${EngineRegistry.displayName(account.harnessId)} yet.`,
      );

    const environment = await this.environment(account, { ...process.env });
    const harness = await this.discover(account, environment);

    if (!harness.available || !harness.executable)
      throw new AgentAccountError(harness.message ?? "This agent account is unavailable.");

    return loginTarget(harness.executable, environment);
  }

  async status(id: string): Promise<AgentAccountStatus> {
    return this.statusOf(await this.account(id));
  }

  async statusOf(account: AgentAccount): Promise<AgentAccountStatus> {
    const inherited = { ...process.env };
    const prepared = await runPromise(
      attempt(() => this.environment(account, inherited)).pipe(Effect.result),
    );

    if (Result.isFailure(prepared)) {
      const cause = prepared.failure;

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

    const environment = prepared.success;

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

    const driver = EngineRegistry.find(account.harnessId);

    if (!driver?.capabilities.usage.quotaWindows) return notApplicable;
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
    const usage = await driver.accounts.usage({
      executable: harness.executable,
      environment,
      cwd: this.dataDirectory,
      signal,
    });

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

        const driver = await this.driver(account);

        if (!driver)
          return unavailable(`${harnessName(account.harnessId)} runs are not supported yet.`);

        const environment = await this.environment(account, { ...process.env });
        const harness = await this.discover(account, environment);

        if (!harness.available || !harness.executable)
          return unavailable(harness.message ?? `${driver.displayName} is unavailable.`);

        const reported = await driver.accounts.models({
          executable: harness.executable,
          environment,
          cwd: this.dataDirectory,
          signal,
        });

        return reported
          ? { agentAccountId, status: "available", ...reported, message: null }
          : unavailable(
              `${driver.displayName} didn't report its models. Update it or check its sign-in, then refresh.`,
            );
      }).pipe(
        Effect.catch((cause) =>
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
    harness: DetectedEngine,
  ): Promise<AgentAccountStatus> {
    const driver = await this.driver(account);

    return driver
      ? driver.accounts.authStatus(account, environment, harness)
      : Promise.resolve(unverifiedAccountStatus(account, harness));
  }
}

const rethrowSecretFailure =
  (key: string) =>
  (cause: unknown): never => {
    if (cause instanceof SecretUnreadableError)
      throw new AgentAccountError(unreadableSecretMessage(key));

    if (cause instanceof SecretKeyUnavailableError)
      throw new AgentAccountError(secretKeyUnavailableMessage);

    throw cause;
  };
