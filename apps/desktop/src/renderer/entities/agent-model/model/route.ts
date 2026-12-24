import type {
  AgentAccountProvider,
  AgentAccountSettings,
  ModelFallbacks,
  ProviderAccount,
} from "@chef/domain";
import { defaultModelFallbacks } from "@chef/domain";

export interface ModelRoute {
  provider: AgentAccountProvider | undefined;
  account: ProviderAccount | undefined;
  usable: boolean;
  backAt: { time: number; account: string } | undefined;
}

export function providerOf(modelId: string): string {
  return modelId.slice(0, modelId.indexOf("/"));
}

export function fallbacksOf(settings: AgentAccountSettings): ModelFallbacks {
  return settings.fallbacks ?? defaultModelFallbacks;
}

export function routeOf(
  modelId: string,
  providers: ReadonlyArray<AgentAccountProvider>,
  fallbacks: ModelFallbacks,
): ModelRoute {
  const provider = providers.find(({ id }) => id === providerOf(modelId));
  const accounts = provider?.accounts ?? [];
  const active = accounts.filter(({ state }) => state === "ready" || state === "used-up");
  const candidates = fallbacks.switchAccounts ? active : active.slice(0, 1);
  const planFirst = fallbacks.billedLast
    ? candidates.toSorted((left, right) => Number(left.billed) - Number(right.billed))
    : candidates;

  const account = planFirst.find(({ state }) => state === "ready");
  const back = candidates
    .flatMap(({ usedUpUntil, name }) =>
      usedUpUntil === null ? [] : [{ time: usedUpUntil, account: name }],
    )
    .toSorted((left, right) => left.time - right.time)[0];

  return {
    provider,
    account,
    usable: account !== undefined || (accounts.length === 0 && provider?.configured === true),
    backAt: account ? undefined : back,
  };
}
