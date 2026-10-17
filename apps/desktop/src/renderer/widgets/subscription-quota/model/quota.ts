import type { AgentAccount, AgentAccountUsage } from "@chef/domain";

export type QuotaWindow = AgentAccountUsage["windows"][number];

export type SubscriptionQuota = {
  account: AgentAccount;
  usage: AgentAccountUsage | undefined;
  error: string | undefined;
};

const plans: Record<string, string> = {
  pro: "Claude Pro",
  max: "Claude Max",
  team: "Claude Team",
  enterprise: "Claude Enterprise",
};

export function planName(subscriptionType: string | null): string {
  if (!subscriptionType) return "Claude subscription";
  return plans[subscriptionType] ?? `Claude ${subscriptionType}`;
}

function measured(window: QuotaWindow): window is QuotaWindow & { utilization: number } {
  return window.utilization !== null;
}

export function headlineWindows(usage: AgentAccountUsage): QuotaWindow[] {
  const windows = usage.windows.filter(measured);
  const preferred = ["five_hour", "seven_day"]
    .map((id) => windows.find((window) => window.id === id))
    .filter((window) => window !== undefined);

  return (preferred.length > 0 ? preferred : windows).slice(0, 2);
}

export function measuredSubscriptions(quotas: readonly SubscriptionQuota[]) {
  return quotas.flatMap(({ account, usage }) =>
    usage?.status === "available" && usage.windows.some(measured) ? [{ account, usage }] : [],
  );
}

export function tightestWindow(quotas: readonly SubscriptionQuota[]) {
  let tightest: { account: AgentAccount; window: QuotaWindow & { utilization: number } } | null =
    null;

  for (const { account, usage } of measuredSubscriptions(quotas))
    for (const window of usage.windows)
      if (measured(window) && (!tightest || window.utilization > tightest.window.utilization))
        tightest = { account, window };

  return tightest;
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const weekday = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

export function formatReset(resetsAt: string | null, now: number): string | null {
  if (resetsAt === null) return null;
  const remaining = Date.parse(resetsAt) - now;

  if (remaining <= 0) return "Resetting now";
  if (remaining < hour) return `Resets in ${Math.max(1, Math.ceil(remaining / minute))}m`;
  if (remaining < day) {
    const hours = Math.floor(remaining / hour);
    const minutes = Math.floor((remaining % hour) / minute);

    return `Resets in ${hours}h${minutes > 0 ? ` ${minutes}m` : ""}`;
  }

  return `Resets ${weekday.format(Date.parse(resetsAt))}`;
}
