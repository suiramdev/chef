import type { MissionUsageSummary } from "@chef/client-runtime/mission-usage";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { PopoverDescription, PopoverTitle } from "@chef/ui/components/popover";
import { Skeleton } from "@chef/ui/components/skeleton";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { IconBack } from "@pixilui/icons/react/back";
import { IconForward } from "@pixilui/icons/react/forward";
import { useEffect, useRef, type CSSProperties, type Ref } from "react";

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
        className="text-muted-foreground/70"
      />
    </NumberFlowGroup>
  );
}

const swatches = ["bg-chart-2", "bg-chart-1", "bg-chart-4", "bg-chart-3", "bg-chart-5"];

type MissionUsageLoad = {
  usage: MissionUsageSummary;
  loading: boolean;
  error: string | undefined;
};

function usageState({ usage, loading, error }: MissionUsageLoad) {
  const partial = usage.partial || loading || !!error;

  return {
    partial,
    amount: usage.costUsd === null ? "Cost unavailable" : costLabel(usage.costUsd),
    state: error ? "Stale" : loading ? "Loading" : partial ? "Partial" : null,
  };
}

const compactTokens = new Intl.NumberFormat(locale, {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function missionTokens({ tokens }: MissionUsageSummary): string | null {
  const counts = Object.values(tokens ?? {}).filter((count) => count !== null);

  return counts.length === 0
    ? null
    : compactTokens.format(counts.reduce((total, count) => total + count, 0));
}

export function MissionCostButton({
  ref,
  onClick,
  ...load
}: MissionUsageLoad & { ref: Ref<HTMLButtonElement>; onClick(): void }) {
  const { usage, loading, error } = load;
  const { amount, state } = usageState(load);
  const restoring = loading && !error;

  return (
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
      title="Reported API-equivalent estimate, not your subscription invoice"
      onClick={onClick}
    >
      {restoring ? (
        <Skeleton aria-hidden="true" className="h-3.5 w-14" />
      ) : (
        <span className="text-foreground tabular-nums">
          {usage.costUsd === null ? (
            amount
          ) : (
            <>
              ≈ <Cost cost={usage.costUsd} />
            </>
          )}
        </span>
      )}
      {!restoring && state && <span>· {state}</span>}
      <IconForward aria-hidden="true" />
    </Button>
  );
}

const metricRow = "flex justify-between gap-3";

export function MissionUsageDetails({
  usage,
  modelNames,
  loading,
  error,
  onBack,
}: {
  usage: MissionUsageSummary;
  modelNames: ReadonlyMap<string, string>;
  loading: boolean;
  error: string | undefined;
  onBack(): void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const { partial, amount, state } = usageState({ usage, loading, error });
  const models = usage.modelCosts
    .map((model, index) => ({
      ...model,
      swatch: swatches[index % swatches.length],
    }))
    .sort((a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1));

  const pricedTotal = models.reduce((sum, model) => sum + (model.costUsd ?? 0), 0);
  useEffect(() => back.current?.focus(), []);

  const showShares = pricedTotal > 0 && models.filter((model) => model.costUsd).length > 1;

  return (
    <div
      style={{ "--number-flow-mask-width": 0 } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
    >
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-1">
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
          <PopoverTitle>Mission usage</PopoverTitle>
        </div>
        <PopoverDescription>API-equivalent estimate · USD</PopoverDescription>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={
                usage.costUsd === null
                  ? "text-lg font-semibold"
                  : "text-3xl/none font-semibold tracking-tight tabular-nums"
              }
            >
              {usage.costUsd === null ? amount : <AmountWithMutedSubCents cost={usage.costUsd} />}
            </p>
            {state && <Badge variant="secondary">{state}</Badge>}
          </div>
          {(partial || usage.costUsd === null) && (
            <p role="status" className="text-xs text-pretty text-muted-foreground">
              {error
                ? "History could not sync. Showing last reported usage."
                : loading
                  ? "Loading history. Totals may be incomplete."
                  : usage.costUsd === null
                    ? "No cost reported. Missing usage is not zero."
                    : "Some queries have no complete report."}
            </p>
          )}
        </div>
      </div>
      {models.length > 0 && (
        <div className="space-y-3 border-t border-border/60 p-4">
          <p className="text-xs font-medium text-muted-foreground">Cost by model</p>
          {showShares && (
            <div aria-hidden="true" className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
              {models.map(
                (model) =>
                  !!model.costUsd && (
                    <div
                      key={model.model}
                      className={`min-w-1 grow-(--share) rounded-full transition-all duration-300 ease-out motion-reduce:transition-none ${model.swatch}`}
                      style={{ "--share": model.costUsd / pricedTotal } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
                    />
                  ),
              )}
            </div>
          )}
          <dl className="space-y-2">
            {models.map((model) => (
              <div key={model.model} className="flex items-start justify-between gap-3">
                <dt className="flex min-w-0 items-start gap-2">
                  {showShares && (
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${model.swatch}`}
                    />
                  )}
                  <span className="min-w-0 wrap-anywhere" title={model.model}>
                    {modelNames.get(model.model) ?? model.model}
                  </span>
                </dt>
                <dd className="shrink-0 text-right tabular-nums">
                  {showShares && model.costUsd !== null && (
                    <span className="mr-2 text-xs text-muted-foreground">
                      <Share share={model.costUsd / pricedTotal} />
                    </span>
                  )}
                  {model.costUsd === null ? (
                    <span className="text-muted-foreground">Unavailable</span>
                  ) : (
                    <Cost cost={model.costUsd} />
                  )}
                  {model.partial && model.costUsd !== null && (
                    <span className="block text-xs text-muted-foreground">Partial</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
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
            <div className="space-y-4 px-2.5 pt-2 pb-2.5">
              <dl className="space-y-1.5">
                {(
                  [
                    ["Input tokens", usage.tokens?.inputTokens],
                    ["Output tokens", usage.tokens?.outputTokens],
                    ["Cache read tokens", usage.tokens?.cacheReadTokens],
                    ["Cache write tokens", usage.tokens?.cacheWriteTokens],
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
                    <Duration duration={usage.durationMs} />
                  </dd>
                </div>
                <div className={metricRow}>
                  <dt className="text-muted-foreground">API duration</dt>
                  <dd className="shrink-0 text-right tabular-nums">
                    <Duration duration={usage.apiDurationMs} />
                  </dd>
                </div>
              </dl>
              <div className="space-y-2 text-xs/relaxed text-pretty text-muted-foreground">
                <p>SDK-reported estimate, not a subscription invoice or an amount owed.</p>
                <p>
                  Includes preparation and delegated agents. Resumed session totals are counted
                  once. Durations sum queries, not elapsed mission time.
                </p>
                <p>
                  {usage.reportedQueries} of {usage.queryCount} known queries reported across{" "}
                  {usage.runCount} {usage.runCount === 1 ? "run" : "runs"}.
                  {usage.tokensPartial ? " Token counts may be incomplete." : ""} Missing reports
                  cannot be reconstructed and are not zero.
                </p>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </div>
  );
}
