import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { McpServer, QuotaPool } from "@agentclientprotocol/sdk/unstable";
import { methods } from "@agentclientprotocol/sdk/unstable";
import {
  type AgentModel,
  type CompactionWindow,
  defaultModelFallbacks,
  type EffortLevel,
  threadBackgroundCompaction,
  threadCompactionWindow,
  type ThreadSettings,
} from "@chef/domain";
import { Option, Schema } from "effect";
import { log } from "evlog";

import type { PluginTool } from "../../plugins/daemon-parts";
import { withoutGitEnvironment } from "../../shared/processes";
import type { SecretStore } from "../../shared/secrets";
import { skillLocation } from "../../skills/catalog";
import { activeSkills, discoverSkills } from "../../skills/discovery";
import { locateSkillsIn } from "../../skills/locate";
import {
  type AgentProfile,
  type CliAgent,
  cliAgent,
  cliAgents,
  type Environment,
  findBinary,
  builtInIds,
  loadCustomAgents,
  hookCommand,
  type LaunchOptions,
  profileDirectory,
  profiledEnvironment,
} from "./agents";
import {
  agentModel,
  type Catalog,
  offeredModels,
  readCatalog,
  splitModel,
  writeCatalog,
} from "./catalog";
import { runCommandLine } from "./command-line";
import { compactionLimits } from "./compaction";
import { type AgentConnection, type ConnectionHandlers, connectAgent } from "./connection";
import {
  CustomAgentError,
  type CustomAgents,
  readCustomAgents,
  writeCustomAgents,
} from "./custom-agents";
import { type HookScripts, writeHookScripts } from "./hook-scripts";
import { judge, type Judgement, type JudgeQuestion } from "./judge";
import type { McpScope, SessionMcp } from "./mcp";
import {
  type MigrationDatabase,
  moveEarlierKeys,
  moveEarlierModels,
  replacementFor,
} from "./migrate";
import { nativeProfile, ProfileStore } from "./profiles";
import {
  type ProviderAccountDatabase,
  ProviderAccounts,
  type StoredProviderAccount,
} from "./provider-accounts";
import { quotaWindows } from "./usage";

const statusTimeoutMs = 15_000;

export type SkillSource = Parameters<typeof discoverSkills>[0];

export type Skill = Awaited<ReturnType<typeof discoverSkills>>[number];

export interface McpHost {
  readonly session: (scope: McpScope) => Promise<SessionMcp>;
}

export interface AdapterRuntimeOptions {
  readonly dataDirectory: string;
  readonly database: ProviderAccountDatabase & MigrationDatabase;
  readonly secrets: SecretStore;
  readonly threadSettings?: () => Promise<ThreadSettings>;
  readonly skills?: {
    readonly home: string | null;
    readonly states: () => Promise<Parameters<typeof activeSkills>[1]>;
  };
  readonly mcp?: McpHost;
  readonly plugins?: {
    readonly agentTools: () => ReadonlyArray<PluginTool>;
    readonly skillFolders: () => ReadonlyArray<string>;
  };
  readonly environment?: () => Environment;
}

export interface Candidate {
  readonly key: string;
  readonly agent: CliAgent;
  readonly model: string;
  readonly effort: EffortLevel | null;
  readonly account: StoredProviderAccount | null;
  readonly billed: boolean;
  readonly asks: boolean;
}

export interface OpenAgent {
  readonly agent: CliAgent;
  readonly account: StoredProviderAccount | null;
  readonly cwd: string;
  readonly environment: Environment;
  readonly gateway: string | null;
  readonly readOnly: boolean;
  readonly runsCommands: boolean;
  readonly trusted: boolean;
  readonly servers: readonly McpServer[];
  readonly handlers: ConnectionHandlers;
}

const ClaudeStatus = Schema.fromJsonString(
  Schema.Struct({
    loggedIn: Schema.Boolean,
    email: Schema.optional(Schema.NullOr(Schema.String)),
    subscriptionType: Schema.optional(Schema.NullOr(Schema.String)),
  }),
);

const decodeClaudeStatus = Schema.decodeUnknownOption(ClaudeStatus);

export interface SignInStatus {
  readonly signedIn: boolean;
  readonly email: string | null;
  readonly plan: string | null;
}

export type ChangeCustomAgents = (
  agents: CustomAgents,
  builtIn: ReadonlySet<string>,
) => { readonly id: string; readonly agents: CustomAgents };

export class AdapterRuntime {
  private readonly accounts = new Map<string, AccountRuntime>();
  private scripts: Promise<HookScripts> | undefined;
  private gate: Promise<string> | undefined;
  readonly root: string;
  readonly catalogPath: string;
  readonly customPath: string;
  private changingAgents: Promise<unknown> = Promise.resolve();
  customRevision = 0;

  constructor(readonly options: AdapterRuntimeOptions) {
    this.root = join(options.dataDirectory, "agents");
    this.catalogPath = join(this.root, "models.json");
    this.customPath = join(this.root, "custom.json");
    loadCustomAgents(this.customPath);
  }

  async changeCustomAgents(change: ChangeCustomAgents): Promise<string> {
    const next = this.changingAgents.then(async () => {
      const current = readCustomAgents(this.customPath);

      if (!current)
        throw new CustomAgentError(
          `Chef can't read ${this.customPath}. Fix or delete it, then try again.`,
        );

      const { id, agents } = change(current, builtInIds);

      await writeCustomAgents(this.customPath, agents);
      loadCustomAgents(this.customPath);
      this.customRevision += 1;

      return id;
    });

    this.changingAgents = next.catch(() => undefined);

    return next;
  }

  environment(): Environment {
    return this.options.environment?.() ?? process.env;
  }

  account(agentAccountId: string): AccountRuntime {
    let account = this.accounts.get(agentAccountId);

    if (!account) {
      account = new AccountRuntime(this, agentAccountId);
      this.accounts.set(agentAccountId, account);
    }

    return account;
  }

  hookScripts(): Promise<HookScripts> {
    this.scripts ??= writeHookScripts(join(this.root, "hooks"));

    return this.scripts;
  }

  gateId(): Promise<string> {
    const path = join(this.root, "gate-id");

    this.gate ??= readFile(path, "utf8").catch(async () => {
      const id = randomUUID().slice(0, 12);

      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await writeFile(path, id, { mode: 0o600 });

      return id;
    });

    return this.gate;
  }

  binary(agent: CliAgent): Promise<string | undefined> {
    return findBinary(agent, this.environment());
  }

  async installed(): Promise<CliAgent[]> {
    const found = await Promise.all(
      cliAgents().map(async (agent) => ((await this.binary(agent)) ? [agent] : [])),
    );

    return found.flat();
  }

  async requireBinary(agent: CliAgent): Promise<string> {
    const binary = await this.binary(agent);

    if (!binary)
      throw new Error(
        `Chef can't find ${agent.name} on this computer. ${
          agent.installUrl ? `Install it from ${agent.installUrl}` : "Check its command in Settings"
        }, then try again.`,
      );

    return binary;
  }

  async skills(cwd: string, untrusted: boolean): Promise<ReadonlyArray<Skill>> {
    const source: SkillSource = {
      location: skillLocation(this.options.dataDirectory),
      home: this.options.skills?.home ?? null,
    };

    const [found, states, fromPlugins] = await Promise.all([
      discoverSkills(source, untrusted ? [] : [cwd]),
      this.options.skills?.states() ?? new Map(),
      Promise.all((this.options.plugins?.skillFolders() ?? []).map(locateSkillsIn)),
    ]);

    const active = activeSkills(found, states);
    const names = new Set(active.map(({ name }) => name));

    return [
      ...active,
      ...fromPlugins
        .flat()
        .filter(({ name }) => !names.has(name))
        .map((skill): Skill => ({ ...skill, origin: "installed", key: skill.directory })),
    ];
  }

  async compaction(): Promise<{
    readonly window: CompactionWindow;
    readonly background: boolean;
  }> {
    const settings = await this.options.threadSettings?.();

    return settings
      ? {
          window: threadCompactionWindow(settings),
          background: threadBackgroundCompaction(settings),
        }
      : { window: "400k", background: false };
  }
}

export class AccountRuntime {
  readonly providerAccounts: ProviderAccounts;
  readonly profiles: ProfileStore;
  private catalog: Promise<Catalog> | undefined;
  private preparing: Promise<void> = Promise.resolve();
  private started: Promise<void> | undefined;

  constructor(
    readonly runtime: AdapterRuntime,
    readonly agentAccountId: string,
  ) {
    const { database, secrets } = runtime.options;

    this.providerAccounts = new ProviderAccounts(database, agentAccountId);
    this.profiles = new ProfileStore(
      database,
      secrets,
      this.providerAccounts,
      join(runtime.root, "profiles"),
    );
  }

  private models(): Promise<Catalog> {
    this.catalog ??= readCatalog(this.runtime.catalogPath);

    return this.catalog;
  }

  judge(question: JudgeQuestion, signal: AbortSignal): Promise<Judgement> {
    return judge(
      this,
      question,
      join(this.runtime.root, "scratch"),
      withoutGitEnvironment({ ...this.runtime.environment() }),
      signal,
    );
  }

  prepare(): Promise<void> {
    const { database, secrets } = this.runtime.options;

    const next = this.preparing.then(async () => {
      await moveEarlierKeys(database, secrets, this.providerAccounts, this.profiles);
      await this.adoptNativeSignIns();
    });

    this.preparing = next.catch(() => undefined);

    return next;
  }

  ready(signal: AbortSignal): Promise<void> {
    this.started ??= this.prepare()
      .then(async () => {
        if ((await this.availableModels()).length === 0) await this.discoverModels(signal);
      })
      .catch((cause: unknown) => {
        this.started = undefined;

        throw cause;
      });

    return this.started;
  }

  async currentModel(model: string | null): Promise<string | undefined> {
    const selected = model === null ? undefined : splitModel(model);

    if (model !== null && selected && cliAgent(selected.agent)) return model;

    const models = await this.availableModels();

    return (model === null ? undefined : replacementFor(model, models)) ?? models[0]?.id;
  }

  async availableModels(): Promise<ReadonlyArray<AgentModel>> {
    const [catalog, installed] = await Promise.all([this.models(), this.runtime.installed()]);

    return installed.flatMap((agent) =>
      (catalog[agent.id] ?? []).map((model) => agentModel(agent, model)),
    );
  }

  async availableModel(id: string): Promise<AgentModel | undefined> {
    return (await this.availableModels()).find((model) => model.id === id);
  }

  async offersModel(id: string): Promise<boolean> {
    return (await this.availableModel(id)) !== undefined;
  }

  async modelEffortLevels(id: string): Promise<readonly EffortLevel[]> {
    return (await this.availableModel(id))?.effortLevels ?? [];
  }

  async changeCustomAgents(change: ChangeCustomAgents): Promise<void> {
    const changed = await this.runtime.changeCustomAgents(change);
    const { [changed]: _forgotten, ...catalog } = await this.models();

    this.catalog = Promise.resolve(catalog);
    await writeCatalog(this.runtime.catalogPath, catalog);
  }

  async discoverModels(signal: AbortSignal): Promise<void> {
    const revision = this.runtime.customRevision;

    loadCustomAgents(this.runtime.customPath);

    const installed = await this.runtime.installed();

    const found = await Promise.all(
      installed.map(async (agent) => {
        const discovered = this.withAgent(
          agent,
          (connection, cwd) => offeredModels(connection, agent, cwd, signal),
          { signal },
        );

        const models = await discovered.catch((cause: unknown) => {
          log.warn({
            action: "agent_models_failed",
            agent: agent.id,
            error: cause instanceof Error ? cause.message : String(cause),
          });

          return [];
        });

        const outdated = agent.custom !== null && revision !== this.runtime.customRevision;

        return models.length > 0 && !outdated ? [[agent.id, models] as const] : [];
      }),
    );

    const catalog = { ...(await this.models()), ...Object.fromEntries(found.flat()) };

    this.catalog = Promise.resolve(catalog);
    await writeCatalog(this.runtime.catalogPath, catalog);
    await moveEarlierModels(this.runtime.options.database, await this.availableModels());
  }

  async withAgent<A>(
    agent: CliAgent,
    use: (connection: AgentConnection, cwd: string) => Promise<A>,
    {
      account,
      signal,
    }: { readonly account?: StoredProviderAccount; readonly signal?: AbortSignal } = {},
  ): Promise<A> {
    const cwd = join(this.runtime.root, "scratch");

    await mkdir(cwd, { recursive: true, mode: 0o700 });

    const connection = await this.open({
      agent,
      account:
        account ??
        this.providerAccounts.preferred(await this.providerAccounts.of(agent.id)) ??
        null,
      cwd,
      environment: this.runtime.environment(),
      gateway: null,
      readOnly: true,
      runsCommands: false,
      trusted: false,
      servers: [],
      handlers: {},
    });

    const stop = () => void connection.close();

    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });

    return use(connection, cwd)
      .catch((cause: unknown) => {
        throw connection.failure(cause);
      })
      .finally(() => {
        signal?.removeEventListener("abort", stop);

        return connection.close();
      });
  }

  async open(options: OpenAgent): Promise<AgentConnection> {
    const { agent, account } = options;
    const [binary, scripts, gateId, profile] = await Promise.all([
      this.runtime.requireBinary(agent),
      this.runtime.hookScripts(),
      this.runtime.gateId(),
      this.profiles.open(agent, account),
    ]);

    const directory = join(this.runtime.root, "launches", agent.id);
    const session = join(directory, "sessions", randomUUID());

    const launch: LaunchOptions = {
      binary,
      environment: options.environment,
      profile,
      hook: hookCommand(scripts),
      hooksDirectory: scripts.hooksDirectory,
      gateway: options.gateway,
      readOnly: options.readOnly,
      runsCommands: options.runsCommands,
      trusted: options.trusted,
      compactAt: compactionLimits[(await this.runtime.compaction()).window],
      directory,
      session,
      gateId,
      servers: options.servers,
    };

    const forget = () => rm(session, { recursive: true, force: true }).catch(() => undefined);

    const opening = async () => {
      await agent.prepare?.(launch);

      return connectAgent(agent.name, agent.launch(launch), options.cwd, options.handlers);
    };

    const connection = await opening().catch(async (cause: unknown) => {
      await forget();

      throw cause;
    });

    return { ...connection, close: () => connection.close().finally(forget) };
  }

  async historyDirectories(agent: CliAgent, environment: Environment): Promise<string[]> {
    if (agent.history === null) return [];

    const accounts = await this.providerAccounts.of(agent.id);
    const profiles = await Promise.all(
      accounts.map((account) => this.profiles.open(agent, account).catch(() => nativeProfile)),
    );

    return [nativeProfile, ...profiles].map((profile) =>
      this.historyDirectory(agent, profile, environment),
    );
  }

  historyDirectory(agent: CliAgent, profile: AgentProfile, environment: Environment): string {
    return join(profileDirectory(agent, profile, environment), agent.history ?? "");
  }

  async candidates(model: string, effort: EffortLevel | null): Promise<ReadonlyArray<Candidate>> {
    const [stored, fallbacks, installed] = await Promise.all([
      this.providerAccounts.all(),
      this.providerAccounts.fallbacks(),
      this.runtime.installed(),
    ]);

    const settings = fallbacks ?? defaultModelFallbacks;

    const offers = (id: string, level: EffortLevel | null, primary: boolean): Candidate[] => {
      const selection = splitModel(id);
      const agent = selection && cliAgent(selection.agent);

      if (!selection || !agent || (!primary && !installed.includes(agent))) return [];

      const own = stored.filter(({ providerId }) => providerId === agent.id);
      const active = own.filter(({ paused }) => !paused);
      const signedIn = active.filter(({ signedOut }) => !signedOut);
      const usable: ReadonlyArray<StoredProviderAccount | null> =
        signedIn.length > 0
          ? signedIn
          : primary && active.length > 0
            ? active
            : own.length === 0
              ? [null]
              : [];

      return usable.slice(0, settings.switchAccounts ? undefined : 1).map((account) => ({
        key: `${id}:${account?.id ?? ""}`,
        agent,
        model: selection.value,
        effort: level,
        account,
        billed: account?.type === "api_key",
        asks: false,
      }));
    };

    const first = offers(model, effort, true);
    const rest = settings.switchModels
      ? settings.models.flatMap((fallback) =>
          fallback.model === model ? [] : offers(fallback.model, fallback.effort ?? effort, false),
        )
      : [];

    if (!settings.billedLast) return [...first, ...rest];

    const plansFirst = (items: ReadonlyArray<Candidate>) =>
      items.toSorted((left, right) => Number(left.billed) - Number(right.billed));

    return first.some(({ billed }) => !billed)
      ? plansFirst([...first, ...rest]).map((item) => ({ ...item, asks: item.billed }))
      : [...first, ...plansFirst(rest)];
  }

  async measured(
    agent: CliAgent,
    account: StoredProviderAccount | null,
    pools: ReadonlyArray<QuotaPool>,
  ): Promise<void> {
    const windows = quotaWindows(pools);

    if (account) await this.providerAccounts.measured(account, windows);
    else await this.providerAccounts.measuredWithoutAccount(agent.id, windows);
  }

  async refreshUsage(): Promise<void> {
    const installed = await this.runtime.installed();

    await Promise.all(
      installed.map(async (agent) => {
        const stored = (await this.providerAccounts.of(agent.id)).filter(
          ({ paused, signedOut }) => !paused && !signedOut,
        );

        for (const account of stored.length > 0 ? stored : [undefined])
          await this.withAgent(
            agent,
            async ({ agent: client, capabilities }) => {
              if (!capabilities.quota) return;

              const { pools } = await client.request(methods.agent.quota.status, {});

              await this.measured(agent, account ?? null, pools);
            },
            { account },
          ).catch((cause: unknown) =>
            log.warn({
              action: "agent_usage_failed",
              agent: agent.id,
              error: cause instanceof Error ? cause.message : String(cause),
            }),
          );
      }),
    );
  }

  async signInStatus(agent: CliAgent, profile: AgentProfile): Promise<SignInStatus> {
    const binary = await this.runtime.binary(agent);
    const unknown: SignInStatus = { signedIn: false, email: null, plan: null };

    if (!binary || !agent.status) return unknown;

    const environment = profiledEnvironment(agent, this.runtime.environment(), profile);

    const result = await runCommandLine(binary, agent.status, {
      environment,
      timeoutMs: statusTimeoutMs,
    });

    if (agent.id !== "claude") return { ...unknown, signedIn: result.ok };

    const status = Option.getOrUndefined(decodeClaudeStatus(result.stdout));

    return {
      signedIn: status?.loggedIn ?? false,
      email: status?.email ?? null,
      plan: status?.subscriptionType ?? null,
    };
  }

  async signOut(agent: CliAgent, accountId: string): Promise<void> {
    const account = (await this.providerAccounts.of(agent.id)).find(({ id }) => id === accountId);

    if (!account) return;

    const profile = await this.profiles.read(account);
    const binary = await this.runtime.binary(agent);

    if (profile?.type === "oauth" && profile.directory !== null && binary && agent.logout) {
      const { ok } = await runCommandLine(binary, agent.logout, {
        environment: profiledEnvironment(agent, this.runtime.environment(), {
          directory: profile.directory,
          variables: {},
        }),
        timeoutMs: statusTimeoutMs,
      });

      if (!ok) log.warn({ action: "agent_sign_out_failed", agent: agent.id });
    }

    await this.profiles.remove(agent, accountId);
  }

  async adoptNativeSignIns(): Promise<void> {
    for (const agent of await this.runtime.installed()) {
      if (!agent.status || (await this.providerAccounts.of(agent.id)).length > 0) continue;

      const status = await this.signInStatus(agent, nativeProfile);

      if (!status.signedIn) continue;

      const id = await this.profiles.save(
        agent,
        { name: status.email ?? "Account 1" },
        { type: "oauth", directory: null },
      );

      if (status.plan) await this.providerAccounts.save({ id }, { plan: status.plan });
    }
  }
}
