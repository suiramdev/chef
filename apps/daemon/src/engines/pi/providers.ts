import {
  currentWindows,
  type AgentAccountProvider,
  type ProviderAccount,
  type ProviderUsage,
} from "@chef/domain";
import type { CredentialInfo } from "@earendil-works/pi-ai";

import type { PiAccountRuntime } from "./account-runtime";
import type { ProviderAccounts, StoredProviderAccount } from "./provider-accounts";
import { isBilled } from "./request-router";

interface ProviderAuthStatus {
  readonly configured: boolean;
  readonly source?: string;
  readonly label?: string;
}

// SAFETY: only Pi's non-secret labels reach this text: a variable name, a file name or the kind of stored credential, never a value.
function sourceLabel(
  status: ProviderAuthStatus,
  stored: CredentialInfo["type"] | undefined,
): string | null {
  if (stored === "oauth") return "Signed in";
  if (stored === "api_key") return "API key saved in Chef";
  if (!status.configured) return null;

  switch (status.source) {
    case "environment":
      return status.label ? `From ${status.label}` : "From the environment";
    case "models_json_key":
      return "From models.json";
    case "models_json_command":
      return "From a models.json command";
    case "runtime":
      return "Set for this session";
    default:
      return status.label ?? "Configured";
  }
}

const currentUsage = (usage: ProviderUsage | null, now: number): ProviderUsage | null =>
  usage && { ...usage, windows: currentWindows(usage.windows, now) };

const describeAccount = (
  accounts: ProviderAccounts,
  account: StoredProviderAccount,
  billed: boolean,
  now = Date.now(),
): ProviderAccount => {
  const limited = accounts.limited(account, now);

  return {
    id: account.id,
    name: account.name,
    method: account.type,
    plan: account.plan,
    hint: account.hint,
    state: account.paused
      ? "paused"
      : account.signedOut
        ? "signed-out"
        : limited
          ? "used-up"
          : "ready",
    usedUpUntil: limited ? account.limitedUntil : null,
    billed,
    usage: currentUsage(account.usage, now),
  };
};

// SAFETY: reread offline before listing so models.json edits and new credentials show without restarting the daemon.
export async function piProviders(pi: PiAccountRuntime): Promise<AgentAccountProvider[]> {
  const runtime = await pi.models();

  await runtime.refresh({ allowNetwork: false });
  const stored = new Map(
    (await runtime.listCredentials()).map(({ providerId, type }) => [providerId, type]),
  );

  const accounts = await pi.providerAccounts.all();
  const usage = await pi.providerAccounts.usageWithoutAccount();

  return (
    runtime
      .getProviders()
      // SAFETY: a provider is configurable here when it exposes chat models or classifier models; the classifier case lets Chef surface a classifier-only provider (e.g. TypeSafe's Jev) in Provider settings and configure it through the same credential flow.
      .filter(
        (provider) =>
          runtime.getModels(provider.id).length > 0 ||
          runtime.getModelsOfType("classifier", provider.id).length > 0,
      )
      .map((provider): AgentAccountProvider => {
        const status = runtime.getProviderAuthStatus(provider.id);
        const storedType = stored.get(provider.id);
        const oauth = provider.auth.oauth;

        return {
          id: provider.id,
          name: provider.name,
          oauth: oauth !== undefined,
          oauthLabel: oauth?.loginLabel ?? null,
          apiKey: provider.auth.apiKey?.login !== undefined,
          configured: status.configured,
          authType:
            storedType ??
            (status.configured ? (runtime.isUsingOAuth(provider.id) ? "oauth" : "api_key") : null),
          source: sourceLabel(status, storedType),
          signedIn: storedType !== undefined,
          usage: accounts.some(({ providerId }) => providerId === provider.id)
            ? null
            : currentUsage(usage.get(provider.id) ?? null, Date.now()),
          accounts: accounts
            .filter(({ providerId }) => providerId === provider.id)
            .map((account) =>
              describeAccount(
                pi.providerAccounts,
                account,
                isBilled(runtime, provider.id, account.type),
              ),
            ),
        };
      })
      .toSorted(
        (left, right) =>
          Number(right.configured) - Number(left.configured) || left.name.localeCompare(right.name),
      )
  );
}
