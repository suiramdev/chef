import { lstat, readdir, realpath, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";

import { type Database } from "@chef/database";
import {
  UUID,
  type AgentAccount,
  type AgentAccountModels,
  type AgentAccountProviders,
  type AgentAccountSettings,
  type AgentAccountStatus,
  defaultAutoEffortCeiling,
  type EffortLevel,
  type ModelFallbacks,
} from "@chef/domain";
import type { SnapshotAgentAccount } from "@chef/protocol";
import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import { cliAgent } from "../engines/adapter/agents";
import {
  type CustomAgentChange,
  CustomAgentError,
  withCustomAgent,
} from "../engines/adapter/custom-agents";
import { noAgentMessage } from "../engines/adapter/driver";
import { agentProviders } from "../engines/adapter/providers";
import type { ChangeCustomAgents } from "../engines/adapter/runtime";
import { type AccountRuntime, AdapterRuntime } from "../engines/adapter/runtime";
import type { DetectedEngine, EngineDriver } from "../engines/engine";
import { EngineRegistry } from "../engines/registry";
import { attempt, noneOnErrorCode, runPromise } from "../shared/errors";
import { withoutGitEnvironment } from "../shared/processes";
import { SecretStore } from "../shared/secrets";

export class AgentAccountError extends Error {
  readonly field = "account";
}

export function snapshotAgentAccount(account: AgentAccount): SnapshotAgentAccount {
  const capabilities = EngineRegistry.find(account.harnessId)?.capabilities;

  return capabilities ? { ...account, capabilities } : account;
}

const isUuid = Schema.is(UUID);

// SAFETY: only Claude Code profiles ever lived in `<data>/agent-accounts/<id>`, and they hold Claude credentials. Each entry is removed only when it is a real UUID-named directory whose realpath is its own path inside the unredirected root, so nothing outside Chef's data directory (and never ~/.claude) is touched.
export function removeClaudeProfileDirectories(dataDirectory: string): Promise<void> {
  return runPromise(
    Effect.gen(function* () {
      const data = yield* attempt(() => realpath(dataDirectory));
      const root = join(data, "agent-accounts");
      const found = yield* attempt(() => lstat(root)).pipe(noneOnErrorCode("ENOENT"));

      if (Option.isNone(found) || !found.value.isDirectory()) return;

      let removed = 0;

      for (const entry of yield* attempt(() => readdir(root))) {
        const directory = join(root, entry);
        const stats = yield* attempt(() => lstat(directory));

        if (
          !isUuid(entry) ||
          !stats.isDirectory() ||
          (yield* attempt(() => realpath(directory))) !== directory
        )
          continue;

        yield* attempt(() => rm(directory, { recursive: true, force: true }));
        removed += 1;
      }

      yield* attempt(() => rmdir(root)).pipe(
        noneOnErrorCode("ENOTEMPTY"),
        noneOnErrorCode("ENOENT"),
      );

      log.info({ action: "claude_profile_directories_removed", removed });
    }),
  );
}

export interface ResolvedAgentAccount {
  account: AgentAccount;
  runtime: AccountRuntime;
  environment: Readonly<Record<string, string | undefined>>;
  defaultModel: string | null;
  defaultEffort: EffortLevel | null;
  defaultEffortAuto: boolean;
  autoEffortCeiling: EffortLevel;
  titleModel: string | null;
  explorationModel?: string;
}

export class AgentAccountManager {
  constructor(
    private readonly database: Database,
    dataDirectory: string,
    // SAFETY: the daemon passes its own runtime with the configured secret store; the default keeps standalone managers on a 0600 key file.
    private readonly adapter: AdapterRuntime = new AdapterRuntime({
      dataDirectory,
      database,
      secrets: new SecretStore({
        directory: dataDirectory,
        backend: "file",
        hasSealedSecrets: () => database.hasSealedSecrets(),
      }),
      threadSettings: () => database.threadSettings(),
    }),
  ) {}

  async setDefault(
    id: string,
    model: string | null,
    effort: EffortLevel | null,
    effortAuto: boolean,
  ): Promise<void> {
    if (!(await this.database.setAgentAccountDefault(id, model, effort, effortAuto)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setTitleModel(id: string, model: string | null): Promise<void> {
    if (!(await this.database.setAgentAccountTitleModel(id, model)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setExplorationModel(id: string, model: string | null): Promise<void> {
    if (!(await this.database.setAgentAccountExplorationModel(id, model)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setAutoEffortCeiling(id: string, ceiling: EffortLevel | null): Promise<void> {
    if (!(await this.database.setAgentAccountAutoEffortCeiling(id, ceiling)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async setFallbacks(id: string, fallbacks: ModelFallbacks): Promise<void> {
    if (new Set(fallbacks.models.map(({ model }) => model)).size !== fallbacks.models.length)
      throw new AgentAccountError("Each model can be listed only once. Remove the duplicate.");

    if (!(await this.database.setAgentAccountFallbacks(id, fallbacks)))
      throw new AgentAccountError("This agent account no longer exists.");

    this.adapter.account(id).providerAccounts.touch();
  }

  async setModels(id: string, models: AgentAccountSettings["models"]): Promise<void> {
    if (new Set(models.map((model) => model.id)).size !== models.length)
      throw new AgentAccountError(
        "Each model can be listed only once. Remove the duplicate model ID.",
      );

    if (!(await this.database.setAgentAccountModels(id, models)))
      throw new AgentAccountError("This agent account no longer exists.");
  }

  async account(id: string): Promise<AgentAccount> {
    const account = (await this.database.snapshot()).agentAccounts.find((item) => item.id === id);

    if (!account) throw new AgentAccountError("This agent account no longer exists.");

    return account;
  }

  private driver(account: AgentAccount): EngineDriver {
    const driver = EngineRegistry.find(account.harnessId);

    if (!driver)
      throw new AgentAccountError(
        `This Chef build has no conversation adapter for ${account.harnessId}.`,
      );

    return driver;
  }

  async resolve(id: string): Promise<ResolvedAgentAccount> {
    const account = await this.account(id);

    const settings = await this.database.agentAccountSettings(account.id);
    const harness = await this.driver(account).accounts.detect();

    if (!harness.available)
      throw new AgentAccountError(harness.message ?? "This agent account is unavailable.");

    if ((await this.adapter.installed()).length === 0) throw new AgentAccountError(noAgentMessage);

    return {
      account,
      runtime: this.adapter.account(account.id),
      environment: withoutGitEnvironment({ ...process.env }),
      defaultModel: settings.defaultModel,
      defaultEffort: settings.defaultEffort,
      defaultEffortAuto: settings.defaultEffortAuto ?? false,
      autoEffortCeiling: settings.autoEffortCeiling ?? defaultAutoEffortCeiling,
      titleModel: settings.titleModel,
      explorationModel: settings.explorationModel,
    };
  }

  async status(id: string): Promise<AgentAccountStatus> {
    const account = await this.account(id);

    return this.inspect(account, await this.driver(account).accounts.detect());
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
        const driver = this.driver(account);
        const harness = await driver.accounts.detect();

        if (!harness.available)
          return unavailable(harness.message ?? `${driver.displayName} is unavailable.`);

        const reported = await driver.accounts.models({
          runtime: this.adapter.account(account.id),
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

  private inspect(account: AgentAccount, harness: DetectedEngine): Promise<AgentAccountStatus> {
    return this.driver(account).accounts.authStatus(
      account,
      harness,
      this.adapter.account(account.id),
    );
  }

  async accountRuntime(id: string): Promise<AccountRuntime> {
    const account = await this.account(id);
    const harness = await this.driver(account).accounts.detect();

    if (!harness.available)
      throw new AgentAccountError(harness.message ?? "Chef found no agent to run.");

    return this.adapter.account(account.id);
  }

  async providers(id: string): Promise<AgentAccountProviders> {
    return { agentAccountId: id, providers: await agentProviders(await this.accountRuntime(id)) };
  }

  async refreshUsage(id: string): Promise<AgentAccountProviders> {
    await (await this.accountRuntime(id)).refreshUsage();

    return this.providers(id);
  }

  async updateProviderAccount(
    id: string,
    accountId: string,
    change: { readonly name?: string; readonly paused?: boolean },
  ): Promise<AgentAccountProviders> {
    const { runtime } = await this.providerAccount(id, accountId);

    await this.database.updateProviderAccount(id, accountId, {
      ...change,
      ...(change.name === undefined ? undefined : { name: change.name.trim() }),
    });

    runtime.providerAccounts.touch();

    return this.providers(id);
  }

  async orderProviderAccounts(
    id: string,
    providerId: string,
    accountIds: ReadonlyArray<string>,
  ): Promise<AgentAccountProviders> {
    const runtime = await this.accountRuntime(id);

    if (!(await this.database.orderProviderAccounts(id, providerId, accountIds)))
      throw new AgentAccountError("These accounts have changed. Check the list and try again.");

    runtime.providerAccounts.touch();

    return this.providers(id);
  }

  async saveCustomAgent(
    id: string,
    { providerId, name, command, args }: CustomAgentChange,
  ): Promise<AgentAccountProviders> {
    return this.changeCustomAgents(id, (agents, builtIn) =>
      withCustomAgent(agents, builtIn, { providerId, name, command, args }),
    );
  }

  async removeCustomAgent(id: string, providerId: string): Promise<AgentAccountProviders> {
    return this.changeCustomAgents(id, (agents) => ({
      id: providerId,
      agents: agents.filter((agent) => agent.id !== providerId),
    }));
  }

  private async changeCustomAgents(
    id: string,
    change: ChangeCustomAgents,
  ): Promise<AgentAccountProviders> {
    const runtime = await this.accountRuntime(id);

    await runtime.changeCustomAgents(change).catch((cause: unknown) => {
      throw cause instanceof CustomAgentError ? new AgentAccountError(cause.message) : cause;
    });

    return this.providers(id);
  }

  async signOutProvider(
    id: string,
    providerId: string,
    accountId?: string,
  ): Promise<AgentAccountProviders> {
    const runtime = await this.accountRuntime(id);
    const { providerAccounts } = runtime;
    const target =
      accountId ?? providerAccounts.preferred(await providerAccounts.of(providerId))?.id;

    const agent = cliAgent(providerId);

    if (agent && target !== undefined) {
      await runtime.signOut(agent, target);
      providerAccounts.touch();
    }

    return this.providers(id);
  }

  async providerAccount(id: string, accountId: string) {
    const runtime = await this.accountRuntime(id);
    const account = (await runtime.providerAccounts.all()).find((item) => item.id === accountId);

    if (!account) throw new AgentAccountError("This account was removed. Refresh the list.");

    return { runtime, account };
  }
}
