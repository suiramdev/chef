import {
  type AgentAccountProvider,
  currentWindows,
  limitStatus,
  type ModelFallbacks,
  pressingWindow,
} from "@chef/domain";

import { clockTime } from "../../../shared/lib/relative-time";
import { routeOf } from "./route";

export interface PlanLimit {
  reached: boolean;
  text: string;
}

export function planLimit(
  modelId: string,
  providers: ReadonlyArray<AgentAccountProvider>,
  fallbacks: ModelFallbacks,
  now: number,
): PlanLimit | undefined {
  const { provider, account: ready } = routeOf(modelId, providers, fallbacks);

  if (!provider) return undefined;
  const accounts = provider.accounts ?? [];
  const usedUp = accounts
    .filter(({ state, usedUpUntil }) => state === "used-up" && (usedUpUntil ?? Infinity) > now)
    .toSorted((left, right) => (left.usedUpUntil ?? Infinity) - (right.usedUpUntil ?? Infinity))[0];

  const account = ready ?? usedUp;

  if (accounts.length > 0 && !account) return undefined;
  const usage = account ? account.usage : provider.usage;
  const window = pressingWindow(currentWindows(usage?.windows ?? [], now), modelId);
  const reached =
    account?.state === "used-up" || (window !== undefined && limitStatus(window) === "reached");

  const resetsAt = account?.usedUpUntil ?? window?.resetsAt ?? null;

  if (!window && resetsAt === null) return undefined;

  const subject =
    account && accounts.length > 1 ? `${account.name} (${provider.name})` : provider.name;

  const limit = window ? `its ${window.label.toLowerCase()} limit` : "its plan's limit";
  const reset = resetsAt === null ? "" : ` Resets ${clockTime(resetsAt, now)}.`;

  return {
    reached,
    text: `${subject} ${reached ? "reached" : "is close to"} ${limit}.${reset}`,
  };
}
