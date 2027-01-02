import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { PopoverDescription, PopoverTitle } from "@chef/ui/components/popover";
import { Skeleton } from "@chef/ui/components/skeleton";
import { WithTooltip } from "@chef/ui/components/tooltip";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { IconBack } from "@pixilui/icons/react/back";
import { IconForward } from "@pixilui/icons/react/forward";
import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from "react";

const locale = "en-US";

const currency = {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
} as const;

const dollars = new Intl.NumberFormat(locale, currency);

function costLabel(cost: number) {
  return cost > 0 && cost < 0.0001 ? "<$0.0001" : dollars.format(cost);
}

function Cost({ cost }: { cost: number }) {
  const tiny = cost > 0 && cost < 0.0001;

  return (
    <NumberFlow
      value={tiny ? 0.0001 : cost}
      prefix={tiny ? "<" : undefined}
      locales={locale}
      format={currency}
    />
  );
}

function Duration({ duration }: { duration: number | null }) {
  if (duration === null) return "Unavailable";
  if (duration < 1000) return <NumberFlow value={duration} suffix=" ms" locales={locale} />;
  return <NumberFlow value={Math.round(duration / 1000)} suffix=" s" locales={locale} />;
}

function Share({ share }: { share: number }) {
  const [prefix, value] =
    share > 0 && share < 0.01
      ? ["<", 0.01]
      : share > 0.99 && share < 1
        ? [">", 0.99]
        : [undefined, share];

  return (
    <NumberFlow
      value={value}
      prefix={prefix}
      locales={locale}
      format={{ style: "percent", maximumFractionDigits: 0 }}
    />
  );
}

function AmountWithMutedSubCents({ cost }: { cost: number }) {
  const [, cents, subCents] = costLabel(cost).match(/^\$([\d,]+\.\d{2})(\d+)$/) ?? [];

  if (!cents || !subCents) return <Cost cost={cost} />;

  return (
    <NumberFlowGroup>
      <NumberFlow
        value={Number(cents.replaceAll(",", ""))}
        locales={locale}
        format={{ ...currency, maximumFractionDigits: 2 }}
      />
      <NumberFlow
        value={Number(subCents)}
        format={{ minimumIntegerDigits: subCents.length, useGrouping: false }}
        className="text-muted-foreground"
      />
    </NumberFlowGroup>
  );
}

const swatches = ["bg-chart-2", "bg-chart-1", "bg-chart-4", "bg-chart-3", "bg-chart-5"];

const estimateNote = "Reported API-equivalent estimate, not your subscription invoice";

type UsageState = "Stale" | "Loading" | "Partial" | null;

const amountOf = (cost: number | null) => (cost === null ? "Cost unavailable" : costLabel(cost));

export function MissionCostButtonView({
  ref,
  cost,
  state,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  cost: number | null;
  state: UsageState;
  onClick(): void;
}) {
  const amount = amountOf(cost);
  const restoring = state === "Loading";

  return (
    <WithTooltip label={estimateNote}>
      <Button
        ref={ref}
        type="button"
        variant="ghost"
        size="sm"
        className="-mr-3"
        aria-label={
          restoring
            ? "Mission usage: loading"
            : `Mission usage: ${amount}${state ? `, ${state.toLowerCase()}` : ""}`
        }
        aria-description={estimateNote}
        onClick={onClick}
      >
        {restoring ? (
          <Skeleton aria-hidden="true" className="h-3.5 w-14" />
        ) : (
          <span className="text-foreground tabular-nums">
            {cost === null ? (
              amount
            ) : (
              <>
                ≈ <Cost cost={cost} />
              </>
            )}
          </span>
        )}
        {!restoring && state && <span>· {state}</span>}
        <IconForward aria-hidden="true" />
      </Button>
    </WithTooltip>
  );
}

const metricRow = "flex justify-between gap-3";

export function ModelShareView({ order, share }: { order: number; share: number }) {
  return (
    <div
      className={`min-w-1 grow-(--share) rounded-full transition-grow duration-300 ease-out motion-reduce:transition-none ${swatches[order % swatches.length]}`}
      style={{ "--share": share } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
    />
  );
}

export function ModelCostView({
  model,
  name,
  order,
  share,
  showShare,
  cost,
  partial,
}: {
  model: string;
  name: string;
  order: number;
  share?: number;
  showShare: boolean;
  cost: number | null;
  partial: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="flex min-w-0 items-start gap-2">
        {showShare && (
          <span
            aria-hidden="true"
            className={`mt-1.5 size-2 shrink-0 rounded-full ${swatches[order % swatches.length]}`}
          />
        )}
        <WithTooltip label={model}>
          <span className="min-w-0 wrap-anywhere">{name}</span>
        </WithTooltip>
      </dt>
      <dd className="shrink-0 text-right tabular-nums">
        {share !== undefined && (
          <span className="mr-2 text-caption text-muted-foreground">
            <Share share={share} />
          </span>
        )}
        {cost === null ? (
          <span className="text-muted-foreground">Unavailable</span>
        ) : (
          <Cost cost={cost} />
        )}
        {partial && cost !== null && (
          <span className="block text-caption text-muted-foreground">Partial</span>
        )}
      </dd>
    </div>
  );
}

function usageNote(state: UsageState, cost: number | null) {
  if (state === "Stale") return "History could not sync. Showing last reported usage.";
  if (state === "Loading") return "Loading history. Totals may be incomplete.";
  if (cost === null) return "No cost reported. Missing usage is not zero.";

  return state === "Partial" ? "Some queries have no complete report." : null;
}

export function MissionUsageDetailsView({
  cost,
  state,
  shares,
  children,
  inputTokens,
  outputTokens,
  cacheReadTokens,
  cacheWriteTokens,
  durationMs,
  apiDurationMs,
  reportedQueries,
  queryCount,
  runCount,
  tokensPartial,
  onBack,
}: {
  cost: number | null;
  state: UsageState;
  shares?: ReactNode;
  children?: ReactNode;
  inputTokens?: number | null;
  outputTokens?: number | null;
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  durationMs: number | null;
  apiDurationMs: number | null;
  reportedQueries: number;
  queryCount: number;
  runCount: number;
  tokensPartial: boolean;
  onBack(): void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  const note = usageNote(state, cost);

  return (
    <div
      style={{ "--number-flow-mask-width": 0 } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
    >
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-1">
          <WithTooltip label="Back to mission details">
            <Button
              ref={back}
              type="button"
              variant="ghost"
              size="icon-sm"
              className="-ml-1.5"
              aria-label="Back to mission details"
              onClick={onBack}
            >
              <IconBack aria-hidden="true" />
            </Button>
          </WithTooltip>
          <PopoverTitle>Mission usage</PopoverTitle>
        </div>
        <PopoverDescription>API-equivalent estimate · USD</PopoverDescription>
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={
                cost === null
                  ? "text-title weight-semibold"
                  : "text-display weight-bold tabular-nums"
              }
            >
              {cost === null ? amountOf(cost) : <AmountWithMutedSubCents cost={cost} />}
            </p>
            {state && <Badge variant="secondary">{state}</Badge>}
          </div>
          <p
            role="status"
            className={note === null ? "sr-only" : "text-caption text-pretty text-muted-foreground"}
          >
            {note}
          </p>
        </div>
      </div>
      {children && (
        <div className="flex flex-col gap-3 border-t border-border/60 p-4">
          <p className="text-caption weight-semibold text-muted-foreground">Cost by model</p>
          {shares && (
            <div aria-hidden="true" className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
              {shares}
            </div>
          )}
          <dl className="flex flex-col gap-2">{children}</dl>
        </div>
      )}
      <div className="border-t border-border/60 p-1.5">
        <Collapsible>
          <CollapsibleTrigger
            className="w-full"
            render={<Button type="button" variant="ghost" size="sm" />}
          >
            <span className="flex flex-1 items-center justify-between gap-2">
              More info
              <IconForward aria-hidden="true" className="size-4 shrink-0" />
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="flex flex-col gap-4 px-2.5 pt-2 pb-2.5">
              <dl className="flex flex-col gap-1.5">
                {(
                  [
                    ["Input tokens", inputTokens],
                    ["Output tokens", outputTokens],
                    ["Cache read tokens", cacheReadTokens],
                    ["Cache write tokens", cacheWriteTokens],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className={metricRow}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="shrink-0 text-right tabular-nums">
                      {value == null ? (
                        "Unavailable"
                      ) : (
                        <NumberFlow value={value} locales={locale} />
                      )}
                    </dd>
                  </div>
                ))}
                <div className={`${metricRow} border-t border-border/60 pt-1.5`}>
                  <dt className="text-muted-foreground">Query duration</dt>
                  <dd className="shrink-0 text-right tabular-nums">
                    <Duration duration={durationMs} />
                  </dd>
                </div>
                <div className={metricRow}>
                  <dt className="text-muted-foreground">API duration</dt>
                  <dd className="shrink-0 text-right tabular-nums">
                    <Duration duration={apiDurationMs} />
                  </dd>
                </div>
              </dl>
              <div className="flex flex-col gap-2 text-caption/relaxed text-pretty text-muted-foreground">
                <p>SDK-reported estimate, not a subscription invoice or an amount owed.</p>
                <p>
                  Includes preparation and delegated agents. Resumed session totals are counted
                  once. Durations sum queries, not elapsed mission time.
                </p>
                <p>
                  {reportedQueries} of {queryCount} known queries reported across {runCount}{" "}
                  {runCount === 1 ? "run" : "runs"}.
                  {tokensPartial ? " Token counts may be incomplete." : ""} Missing reports cannot
                  be reconstructed and are not zero.
                </p>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </div>
  );
}
