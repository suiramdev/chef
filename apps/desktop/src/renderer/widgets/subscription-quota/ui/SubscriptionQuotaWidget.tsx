import { IconClaudeai } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconClaudeai";
import type { AgentAccount, AgentAccountUsage } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { Progress, ProgressLabel, ProgressValue } from "@chef/ui/components/progress";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useState } from "react";

import { formatCompactRelativeTime, useMinuteClock } from "../../../shared/lib/relative-time";
import {
  formatReset,
  headlineWindows,
  measuredSubscriptions,
  planName,
  tightestWindow,
  type QuotaWindow,
  type SubscriptionQuota,
} from "../model/quota";
import { useSubscriptionQuotas } from "../model/use-subscription-quotas";

const rotateEvery = 15_000;

const shortLabels: Record<string, string> = { five_hour: "5h", seven_day: "Week" };

const percent = (utilization: number) => `${Math.round(utilization)}%`;

function QuotaBar({ window }: { window: QuotaWindow }) {
  return (
    <Progress value={window.utilization}>
      <ProgressLabel>{window.label}</ProgressLabel>
      <ProgressValue />
    </Progress>
  );
}

function windowsSummary(windows: readonly QuotaWindow[]) {
  return windows.map((window) => `${window.label} ${percent(window.utilization ?? 0)}`).join(", ");
}

function SubscriptionDetails({ quota, now }: { quota: SubscriptionQuota; now: number }) {
  const { account, usage, error } = quota;
  const windows = usage?.status === "available" ? usage.windows : [];
  const headingId = `subscription-quota-${account.id}`;

  return (
    <section aria-labelledby={headingId} className="space-y-3 border-t border-border/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 id={headingId} className="min-w-0 font-medium wrap-anywhere">
          {account.name}
        </h3>
        {usage?.subscriptionType && (
          <Badge variant="secondary">{planName(usage.subscriptionType)}</Badge>
        )}
      </div>
      {windows.length > 0 ? (
        <ul className="space-y-3">
          {windows.map((window) => {
            const reset = formatReset(window.resetsAt, now);

            return (
              <li key={window.id} className="space-y-1">
                {window.utilization === null ? (
                  <p className="flex justify-between gap-3">
                    <span>{window.label}</span>
                    <span className="text-muted-foreground">Unavailable</span>
                  </p>
                ) : (
                  <QuotaBar window={window} />
                )}
                {reset && (
                  <p className="text-xs text-muted-foreground">
                    <time dateTime={window.resetsAt ?? undefined}>{reset}</time>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-pretty text-muted-foreground">
          {error ?? usage?.message ?? "Checking quota…"}
        </p>
      )}
      {error && windows.length > 0 && (
        <p role="status" className="text-xs text-pretty text-muted-foreground">
          Refresh failed. Showing the last reported quota.
        </p>
      )}
    </section>
  );
}

function Slide({ account, usage }: { account: AgentAccount; usage: AgentAccountUsage }) {
  const windows = headlineWindows(usage);

  return (
    <span className="block motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-300">
      <span className="flex items-center gap-1.5 xl:hidden">
        <IconClaudeai aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        {windows.map((window) => (
          <span key={window.id} className="tabular-nums">
            <span className="text-muted-foreground">{shortLabels[window.id] ?? window.label}</span>{" "}
            {percent(window.utilization ?? 0)}
          </span>
        ))}
      </span>
      <span className="hidden space-y-2.5 xl:block">
        <span className="flex min-w-0 items-baseline justify-between gap-2 text-xs">
          <span className="truncate font-medium">{account.name}</span>
          <span className="shrink-0 text-muted-foreground">{planName(usage.subscriptionType)}</span>
        </span>
        {windows.map((window) => (
          <QuotaBar key={window.id} window={window} />
        ))}
      </span>
    </span>
  );
}

export function SubscriptionQuotaWidget({
  accounts,
  connected,
}: {
  accounts: readonly AgentAccount[];
  connected: boolean;
}) {
  const { quotas, loading, readAt, revalidate } = useSubscriptionQuotas(accounts, connected);
  const now = useMinuteClock();
  const [open, setOpen] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [position, setPosition] = useState(0);
  const subscriptions = quotas.filter(({ usage }) => usage?.status !== "not-applicable");
  const slides = measuredSubscriptions(quotas);
  const withoutQuota = subscriptions.length - slides.length;
  const index = slides.length > 0 ? position % slides.length : 0;
  const paused = open || engaged || slides.length < 2;
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => setPosition((current) => current + 1), rotateEvery);

    return () => window.clearTimeout(timer);
  }, [paused, position]);

  const shown = slides[index];

  if (!shown) return null;

  const tightest = tightestWindow(quotas);
  const headline = headlineWindows(shown.usage);

  return (
    <div
      className="fixed right-4 bottom-4 z-40"
      onPointerEnter={() => setEngaged(true)}
      onPointerLeave={() => setEngaged(false)}
      onFocus={() => setEngaged(true)}
      onBlur={() => setEngaged(false)}
    >
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);

          if (next) revalidate();
        }}
      >
        <PopoverTrigger
          openOnHover
          delay={200}
          closeDelay={150}
          aria-label={`Subscription quota, ${shown.account.name}: ${windowsSummary(headline)}. Show all subscriptions.`}
          render={
            <button
              type="button"
              className="block min-h-9 rounded-lg bg-popover px-3 py-2 text-left text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:w-60 xl:p-3"
            />
          }
        >
          <Slide key={shown.account.id} account={shown.account} usage={shown.usage} />
          {slides.length > 1 && (
            <span aria-hidden="true" className="mt-2 hidden justify-center gap-1 xl:flex">
              {slides.map(({ account }, dot) => (
                <span
                  key={account.id}
                  className={`size-1.5 rounded-full transition-colors duration-300 motion-reduce:transition-none ${dot === index ? "bg-foreground" : "bg-muted-foreground/30"}`}
                />
              ))}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          className="max-h-(--available-height) w-80 max-w-(--available-width)"
        >
          <div className="-m-2.5 min-h-0 overflow-y-auto overscroll-contain">
            <div className="space-y-3 p-4">
              <PopoverHeader>
                <PopoverTitle>Subscriptions</PopoverTitle>
                <PopoverDescription>
                  {subscriptions.length}{" "}
                  {subscriptions.length === 1 ? "subscription" : "subscriptions"}
                  {withoutQuota > 0 && ` · ${withoutQuota} without quota`}
                </PopoverDescription>
              </PopoverHeader>
              {tightest && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Closest to its limit</p>
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 wrap-anywhere">
                      {tightest.account.name} · {tightest.window.label}
                    </span>
                    <span className="shrink-0 text-2xl/none font-semibold tracking-tight tabular-nums">
                      {percent(tightest.window.utilization)}
                    </span>
                  </p>
                </div>
              )}
            </div>
            {subscriptions.map((quota) => (
              <SubscriptionDetails key={quota.account.id} quota={quota} now={now} />
            ))}
            <p
              role="status"
              className="flex items-center gap-2 border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground"
            >
              {loading ? (
                <>
                  <span className="motion-reduce:hidden">
                    <Spinner aria-hidden="true" />
                  </span>
                  Refreshing…
                </>
              ) : readAt !== undefined ? (
                `Updated ${formatCompactRelativeTime(new Date(readAt).toISOString(), now)}${now - readAt < 60_000 ? "" : " ago"}`
              ) : null}
            </p>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
