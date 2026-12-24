import type { AgentAccountSettings, EffortLevel, ProviderAccount } from "@chef/domain";

import { fallbacksOf, type ModelRoute } from "../../../entities/agent-model";
import { plural } from "../../../shared/lib/plural";
import { clockTime } from "../../../shared/lib/relative-time";

export interface OrderedModel {
  id: string;
  effort: EffortLevel | null;
  auto: boolean;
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
