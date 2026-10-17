import { IconClaudeai } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconClaudeai";
import type { AgentAccount } from "@chef/domain";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { Progress } from "@chef/ui/components/progress";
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

const percent = (utilization: number) => `${Math.round(utilization)}%`;

function WindowRow({ window, now }: { window: QuotaWindow; now: number }) {
  const reset = formatReset(window.resetsAt, now);

  return (
    <li>
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 truncate">{window.label}</span>
        {reset && (
          <time
            dateTime={window.resetsAt ?? undefined}
            className="ml-auto shrink-0 text-xs text-muted-foreground"
          >
            {reset}
          </time>
        )}
        <span
          className={`w-9 shrink-0 text-right font-medium ${reset ? "" : "ml-auto"} ${window.utilization === null ? "text-muted-foreground" : ""}`}
        >
          {window.utilization === null ? "–" : percent(window.utilization)}
        </span>
      </div>
      {window.utilization !== null && (
        <Progress value={window.utilization} aria-label={window.label} className="mt-2" />
      )}
    </li>
  );
}

function SubscriptionDetails({
  quota,
  now,
  titled,
}: {
  quota: SubscriptionQuota;
  now: number;
  titled: boolean;
}) {
  const { account, usage, error } = quota;
  const windows = usage?.status === "available" ? usage.windows : [];
  const headingId = `subscription-quota-${account.id}`;

  return (
    <section
      aria-labelledby={titled ? headingId : undefined}
      aria-label={titled ? undefined : account.name}
      className="space-y-3 border-t border-border/60 px-4 py-3.5"
    >
      {titled && (
        <div className="flex items-baseline justify-between gap-3">
          <h3 id={headingId} className="min-w-0 truncate font-medium">
            {account.name}
          </h3>
          {usage?.subscriptionType && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {planName(usage.subscriptionType)}
            </span>
          )}
        </div>
      )}
      {windows.length > 0 ? (
        <ul className="space-y-3.5">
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
  const several = subscriptions.length > 1;
  const summary = several
    ? `${subscriptions.length} subscriptions`
    : planName(shown.usage.subscriptionType);

  const updated =
    readAt === undefined
      ? null
      : now - readAt < 60_000
        ? "Just now"
        : `${formatCompactRelativeTime(new Date(readAt).toISOString(), now)} ago`;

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
            className="flex items-center gap-2 leading-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
          >
            <IconClaudeai aria-hidden="true" className="size-3.5 shrink-0" />
            {rotating && <span className="max-w-28 truncate">{shown.account.name}</span>}
            <Progress value={primary.utilization} className="w-20" />
            <span className="min-w-7 text-right font-medium">{percent(primary.utilization)}</span>
          </span>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={6}
          className="max-h-(--available-height) w-80 max-w-(--available-width)"
        >
          <div className="-m-2.5 min-h-0 overflow-y-auto overscroll-contain">
            <div className="flex items-center gap-2.5 px-4 py-3">
              <IconClaudeai aria-hidden="true" className="size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <PopoverTitle>Claude usage</PopoverTitle>
                <PopoverDescription>{summary}</PopoverDescription>
              </div>
              <p
                role="status"
                className="flex shrink-0 items-center gap-1.5 self-start text-xs text-muted-foreground"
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
            {several && tightest && (
              <div className="flex items-baseline justify-between gap-3 border-t border-border/60 px-4 py-3">
                <p className="min-w-0">
                  <span className="block text-xs text-muted-foreground">Closest to its limit</span>
                  <span className="block truncate">
                    {tightest.account.name} · {tightest.window.label}
                  </span>
                </p>
                <p className="shrink-0 text-2xl/none font-semibold tracking-tight">
                  {percent(tightest.window.utilization)}
                </p>
              </div>
            )}
            {subscriptions.map((quota) => (
              <SubscriptionDetails
                key={quota.account.id}
                quota={quota}
                now={now}
                titled={several}
              />
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
