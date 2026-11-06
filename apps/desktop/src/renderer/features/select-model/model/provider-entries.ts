import type { ModelChoice } from "./selection";

export interface ProviderEntry {
  id: string;
  agentAccountId: string;
  modelProviderId: string | null;
  carriesDefault: boolean;
}

// SAFETY: Pi addresses models as `<provider>/<model>`; ids without that shape stay under their account.
export function modelProviderId(model: string): string | null {
  const slash = model.indexOf("/");

  return slash > 0 && slash < model.length - 1 ? model.slice(0, slash) : null;
}

export function providerEntryId(agentAccountId: string, provider: string | null): string {
  return provider === null ? agentAccountId : `${agentAccountId}/${provider}`;
}

// SAFETY: an account without models yet keeps one entry, so its loading and status stay visible in the rail.
export function accountProviderEntries(
  agentAccountId: string,
  models: ReadonlyArray<{ id: string }>,
  defaultModel: string | null,
): ProviderEntry[] {
  const providers = [...new Set(models.map((model) => modelProviderId(model.id)))];

  if (providers.length === 0) providers.push(null);

  const preferred = defaultModel === null ? undefined : modelProviderId(defaultModel);
  const carrier =
    preferred !== undefined && providers.includes(preferred) ? preferred : providers[0];

  return providers.map((provider) => ({
    id: providerEntryId(agentAccountId, provider),
    agentAccountId,
    modelProviderId: provider,
    carriesDefault: provider === carrier,
  }));
}

export function choiceEntryId(choice: ModelChoice, entries: ReadonlyArray<ProviderEntry>): string {
  const own = entries.filter((entry) => entry.agentAccountId === choice.agentAccountId);
  const { agentAccountId, model } = choice;
  const target =
    model === null
      ? undefined
      : own.find((entry) => entry.id === providerEntryId(agentAccountId, modelProviderId(model)));

  return (target ?? own.find((entry) => entry.carriesDefault))?.id ?? choice.agentAccountId;
}
