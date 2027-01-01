import type { ModelChoice } from "./selection";

export interface ProviderEntry {
  id: string;
  agentAccountId: string;
  modelProviderId: string | null;
  carriesDefault: boolean;
}

// SAFETY: a model ID is `<agent>/<model>`, such as `claude/opus`; ids without that shape stay under their account.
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
  const { agentAccountId, model } = choice;

  if (model !== null) {
    const own = providerEntryId(agentAccountId, modelProviderId(model));

    // SAFETY: an account whose models haven't loaded has only its placeholder entry; the model's provider shows once they load.
    return entries.some((entry) => entry.id === own)
      ? own
      : (entries.find(
          (entry) => entry.agentAccountId === agentAccountId && entry.modelProviderId === null,
        )?.id ?? own);
  }

  return (
    entries.find((entry) => entry.agentAccountId === agentAccountId && entry.carriesDefault)?.id ??
    agentAccountId
  );
}
