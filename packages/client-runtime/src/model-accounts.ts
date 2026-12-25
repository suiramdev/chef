import type {
  AgentAccountProvider,
  AgentAccountSettings,
  EffortLevel,
  ModelFallbacks,
  ProviderAccount,
} from "@chef/domain";
import { defaultModelFallbacks } from "@chef/domain";

import { plural } from "./plural";

export interface OrderedModel {
  id: string;
  effort: EffortLevel | null;
  auto: boolean;
}

export interface ModelRoute {
  provider: AgentAccountProvider | undefined;
  account: ProviderAccount | undefined;
  usable: boolean;
  backAt: { time: number; account: string } | undefined;
}

const hour = 60 * 60_000;

export function clockTime(time: number, now: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    ...(time - now > 20 * hour ? { weekday: "short" as const } : undefined),
  }).format(time);
}

export function providerOf(modelId: string): string {
  return modelId.slice(0, modelId.indexOf("/"));
}

export function fallbacksOf(settings: AgentAccountSettings): ModelFallbacks {
  return settings.fallbacks ?? defaultModelFallbacks;
}

export function modelOrder(settings: AgentAccountSettings): OrderedModel[] {
  const first: OrderedModel[] =
    settings.defaultModel === null
      ? []
      : [
          {
            id: settings.defaultModel,
            effort: settings.defaultEffort,
            auto: settings.defaultEffortAuto ?? false,
          },
        ];

  return [
    ...first,
    ...fallbacksOf(settings)
      .models.filter(({ model }) => model !== settings.defaultModel)
      .map(({ model, effort }) => ({ id: model, effort, auto: false })),
  ];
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

export function describeRoute(route: ModelRoute, inUse: boolean, now: number): string {
  const { provider, account, backAt } = route;

  if (!provider) return "This provider isn't available";
  const accounts = provider.accounts ?? [];
  const say = (text: string) => `${provider.name} · ${text}`;

  if (accounts.length === 0)
    return say(provider.configured ? (provider.source ?? "connected") : "not connected");

  if (!account) {
    if (backAt) return say(`back at ${clockTime(backAt.time, now)}`);
    if (accounts.some(({ state }) => state === "used-up")) return say("used up");
    if (accounts.every(({ state }) => state === "paused")) return say("paused");

    return say("signed out");
  }

  const skipped = accounts
    .slice(0, accounts.indexOf(account))
    .find(({ state }) => state === "used-up");

  if (inUse && skipped) return say(`on ${account.name} while ${skipped.name} is used up`);

  const ready = accounts.filter(({ state }) => state === "ready").length;

  if (accounts.length > 1)
    return say(inUse ? `on ${account.name}` : `${plural(ready, "account")} ready`);

  return say(account.billed ? "billed per use" : account.name);
}

export function describeAccount(account: ProviderAccount): string {
  if (account.method === "api_key")
    return account.hint ? `API key ending in ${account.hint}` : "API key";

  return [account.plan ? `${account.plan} plan` : "Signed in", account.hint]
    .filter(Boolean)
    .join(" · ");
}
