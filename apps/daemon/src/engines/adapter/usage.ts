import type { QuotaPool } from "@agentclientprotocol/sdk/unstable";
import {
  currentWindows,
  limitStatus,
  pressingWindow,
  type ProviderUsageWindow,
} from "@chef/domain";
import { Predicate } from "effect";

const statuses: Readonly<Record<string, "allowed" | "warning" | "reached">> = {
  ok: "allowed",
  warning: "warning",
  exceeded: "reached",
};

const families = ["opus", "sonnet", "haiku", "fable"];

export const quotaWindows = (pools: ReadonlyArray<QuotaPool>): ProviderUsageWindow[] =>
  pools.flatMap((pool) =>
    pool.meters.map((meter) => {
      const label = meter.label ?? pool.label ?? meter.meterId;
      const resetsAt = Date.parse(meter.resetsAt ?? "");
      const status = meter.status ? statuses[meter.status] : undefined;
      const family = families.find((name) => label.toLowerCase().includes(name));

      return {
        label,
        usedPercent: Predicate.isNumber(meter.usedPercent) ? Math.round(meter.usedPercent) : null,
        resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
        ...(status ? { status } : undefined),
        ...(family ? { modelFamily: family } : undefined),
      };
    }),
  );

export function resetTime(until: number, now = Date.now()): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    ...(until - now > 20 * 60 * 60_000 ? { weekday: "long" as const } : undefined),
  }).format(until);
}

export function reachedWindow(
  windows: ReadonlyArray<ProviderUsageWindow>,
  model: string,
): ProviderUsageWindow | undefined {
  const window = pressingWindow(currentWindows(windows, Date.now()), model);

  return window && limitStatus(window) === "reached" ? window : undefined;
}
