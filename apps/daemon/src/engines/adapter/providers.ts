import {
  type AgentAccountProvider,
  currentWindows,
  type ProviderAccount,
  type ProviderUsage,
} from "@chef/domain";

import { cliAgents } from "./agents";
import type { ProviderAccounts, StoredProviderAccount } from "./provider-accounts";
import type { AccountRuntime } from "./runtime";

const currentUsage = (usage: ProviderUsage | null, now: number): ProviderUsage | null =>
  usage && { ...usage, windows: currentWindows(usage.windows, now) };

const stateOf = (account: StoredProviderAccount, limited: boolean): ProviderAccount["state"] => {
  if (account.paused) return "paused";
  if (account.signedOut) return "signed-out";

  return limited ? "used-up" : "ready";
};

const describeAccount = (
  accounts: ProviderAccounts,
  account: StoredProviderAccount,
  now = Date.now(),
): ProviderAccount => {
  const limited = accounts.limited(account, now);

  return {
    id: account.id,
    name: account.name,
    method: account.type,
    plan: account.plan,
    hint: account.hint,
    state: stateOf(account, limited),
    usedUpUntil: limited ? account.limitedUntil : null,
    billed: account.type === "api_key",
    usage: currentUsage(account.usage, now),
  };
};

export async function agentProviders(runtime: AccountRuntime): Promise<AgentAccountProvider[]> {
  const [installed, accounts, usage] = await Promise.all([
    runtime.runtime.installed(),
    runtime.providerAccounts.all(),
    runtime.providerAccounts.usageWithoutAccount(),
  ]);

  return cliAgents().map((agent): AgentAccountProvider => {
    const own = accounts.filter(({ providerId }) => providerId === agent.id);
    const present = installed.some(({ id }) => id === agent.id);
    const first = own[0];

    const source = !present
      ? agent.installUrl
        ? `Not installed. Get it from ${agent.installUrl}`
        : "Not installed"
      : agent.approvals === "best-effort"
        ? `Uses the sign-in you set up in ${agent.name}. Chef can't guarantee that it asks before every action`
        : agent.login === null
          ? `Uses the sign-in you set up in ${agent.name}`
          : null;

    return {
      id: agent.id,
      name: agent.name,
      oauth: agent.login !== null,
      oauthLabel: agent.planLabel,
      apiKey: agent.keys.length > 0,
      configured: present && (agent.login === null || own.length > 0),
      authType: first?.type ?? null,
      source,
      signedIn: own.length > 0,
      installed: present,
      installUrl: agent.installUrl || undefined,
      custom: agent.custom ?? undefined,
      usage: first ? null : currentUsage(usage.get(agent.id) ?? null, Date.now()),
      accounts: own.map((account) => describeAccount(runtime.providerAccounts, account)),
    };
  });
}
