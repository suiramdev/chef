import type { MissionUsageSummary } from "@chef/client-runtime/mission-usage";
import type { Ref } from "react";

import {
  MissionCostButtonView,
  MissionUsageDetailsView,
  ModelCostView,
  ModelShareView,
} from "./MissionUsageView";

type MissionUsageLoad = {
  usage: MissionUsageSummary;
  loading: boolean;
  error: string | undefined;
};

function usageState({ usage, loading, error }: MissionUsageLoad) {
  return error ? "Stale" : loading ? "Loading" : usage.partial ? "Partial" : null;
}

const compactTokens = new Intl.NumberFormat("en-US", {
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
  return (
    <MissionCostButtonView
      ref={ref}
      cost={load.usage.costUsd}
      state={usageState(load)}
      onClick={onClick}
    />
  );
}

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
  const models = usage.modelCosts
    .map((model, index) => ({
      ...model,
      order: index,
    }))
    .sort((a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1));

  const pricedTotal = models.reduce((sum, model) => sum + (model.costUsd ?? 0), 0);
  const showShares = pricedTotal > 0 && models.filter((model) => model.costUsd).length > 1;

  return (
    <MissionUsageDetailsView
      cost={usage.costUsd}
      state={usageState({ usage, loading, error })}
      shares={
        showShares
          ? models.map(
              (model) =>
                !!model.costUsd && (
                  <ModelShareView
                    key={model.model}
                    order={model.order}
                    share={model.costUsd / pricedTotal}
                  />
                ),
            )
          : undefined
      }
      inputTokens={usage.tokens?.inputTokens}
      outputTokens={usage.tokens?.outputTokens}
      cacheReadTokens={usage.tokens?.cacheReadTokens}
      cacheWriteTokens={usage.tokens?.cacheWriteTokens}
      durationMs={usage.durationMs}
      apiDurationMs={usage.apiDurationMs}
      reportedQueries={usage.reportedQueries}
      queryCount={usage.queryCount}
      runCount={usage.runCount}
      tokensPartial={usage.tokensPartial}
      onBack={onBack}
    >
      {models.length > 0
        ? models.map((model) => (
            <ModelCostView
              key={model.model}
              model={model.model}
              name={modelNames.get(model.model) ?? model.model}
              order={model.order}
              showShare={showShares}
              share={showShares && model.costUsd !== null ? model.costUsd / pricedTotal : undefined}
              cost={model.costUsd}
              partial={model.partial}
            />
          ))
        : undefined}
    </MissionUsageDetailsView>
  );
}
