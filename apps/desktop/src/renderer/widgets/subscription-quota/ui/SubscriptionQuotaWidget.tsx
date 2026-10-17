import { IconClaudeai } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconClaudeai";
import type { AgentAccount } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { Progress } from "@chef/ui/components/progress";
import { Spinner } from "@chef/ui/components/spinner";
import NumberFlow from "@number-flow/react";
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

const percent = (utilization: number) => `${Math.round(utilization)}%`;

function Percent({ value }: { value: number }) {
  return <NumberFlow value={Math.round(value)} suffix="%" locales="en-US" />;
}

function WindowRow({ window, now }: { window: QuotaWindow; now: number }) {
  const reset = formatReset(window.resetsAt, now);

  return (
    <li className="space-y-1">
      <div className="flex items-center gap-3">
        <span className="w-18 shrink-0 truncate text-xs text-muted-foreground" title={window.label}>
          {window.label}
        </span>
        {window.utilization === null ? (
          <span className="text-xs text-muted-foreground">Unavailable</span>
        ) : (
          <>
            <Progress value={window.utilization} aria-label={window.label} className="flex-1" />
            <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums">
              <Percent value={window.utilization} />
            </span>
          </>
        )}
      </div>
      {reset && (
        <time
          dateTime={window.resetsAt ?? undefined}
          className="block pl-21 text-xs text-muted-foreground"
        >
          {reset}
        </time>
      )}
    </li>
  );
}

function SubscriptionDetails({ quota, now }: { quota: SubscriptionQuota; now: number }) {
  const { account, usage, error } = quota;
  const windows = usage?.status === "available" ? usage.windows : [];
  const headingId = `subscription-quota-${account.id}`;

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 border-t border-border/60 px-4 py-3.5"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 id={headingId} className="min-w-0 truncate text-sm font-medium">
          {account.name}
        </h3>
        {usage?.subscriptionType && (
          <Badge variant="secondary">{planName(usage.subscriptionType)}</Badge>
        )}
      </div>
      {windows.length > 0 ? (
        <ul className="space-y-2.5">
          {windows.map((window) => (
            <WindowRow key={window.id} window={window} now={now} />
          ))}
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
  const index = slides.length > 0 ? position % slides.length : 0;
  const paused = open || engaged || slides.length < 2;

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => setPosition((current) => current + 1), rotateEvery);

    return () => window.clearTimeout(timer);
  }, [paused, position]);

  const shown = slides[index];
  const primary = shown && headlineWindows(shown.usage)[0];

  if (!shown || primary?.utilization == null) return null;

  const tightest = tightestWindow(quotas);
  const rotating = slides.length > 1;
  const tightestReset = tightest && formatReset(tightest.window.resetsAt, now);
  const updated =
    readAt === undefined
      ? null
      : now - readAt < 60_000
        ? "Updated just now"
        : `Updated ${formatCompactRelativeTime(new Date(readAt).toISOString(), now)} ago`;

  return (
    <div
      className="-mt-1 flex h-7 shrink-0 items-center justify-end px-2"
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
          delay={120}
          closeDelay={120}
          aria-label={`Claude usage, ${shown.account.name}: ${primary.label} ${percent(primary.utilization)}. Show all subscriptions.`}
          render={
            <button
              type="button"
              className="flex h-6 items-center rounded-md px-2 text-xs text-muted-foreground outline-none transition duration-150 ease-out hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-97 data-popup-open:bg-muted data-popup-open:text-foreground motion-reduce:transition-none"
            />
          }
        >
          <span
            key={shown.account.id}
            className="flex items-center gap-2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
          >
            <IconClaudeai aria-hidden="true" className="size-3.5 shrink-0" />
            {rotating && <span className="max-w-28 truncate">{shown.account.name}</span>}
            <Progress value={primary.utilization} className="w-20" />
            <span className="min-w-8 text-right font-medium tabular-nums">
              <Percent value={primary.utilization} />
            </span>
          </span>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={6}
          className="max-h-(--available-height) w-80 max-w-(--available-width)"
        >
          <div className="-m-2.5 min-h-0 overflow-y-auto overscroll-contain">
            <div className="flex items-center gap-3 px-4 pt-4 pb-3">
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground [&_svg]:size-4"
              >
                <IconClaudeai />
              </span>
              <div className="min-w-0 flex-1">
                <PopoverTitle>Claude usage</PopoverTitle>
                <PopoverDescription>
                  {subscriptions.length}{" "}
                  {subscriptions.length === 1 ? "subscription" : "subscriptions"}
                </PopoverDescription>
              </div>
            </div>
            {tightest && (
              <div className="px-4 pb-4">
                <div className="rounded-lg bg-muted/60 px-3 py-2.5">
                  <p className="text-xs text-muted-foreground">Closest to its limit</p>
                  <div className="mt-1 flex items-end justify-between gap-3">
                    <p className="min-w-0 text-sm">
                      <span className="block truncate font-medium">{tightest.account.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {tightest.window.label}
                        {tightestReset && ` · ${tightestReset}`}
                      </span>
                    </p>
                    <p className="shrink-0 text-3xl/none font-semibold tracking-tight tabular-nums">
                      <Percent value={tightest.window.utilization} />
                    </p>
                  </div>
                </div>
              </div>
            )}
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
              ) : (
                updated
              )}
            </p>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
