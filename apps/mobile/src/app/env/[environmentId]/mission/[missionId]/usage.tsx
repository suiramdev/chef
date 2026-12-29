import { modelName } from "@chef/client-runtime/spending-facts";
import { useLocalSearchParams } from "expo-router";

import { useEnvironment } from "../../../../../model/use-environments";
import { useThread } from "../../../../../model/use-thread";
import {
  ModelCostView,
  UsageView,
} from "../../../../../screens/env/environmentId/mission/missionId/usage-view";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});

const count = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const time = (ms: number | null) => {
  if (ms === null) return "Not reported";
  const seconds = Math.round(ms / 1000);

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

const tokens = (value: number | null | undefined) =>
  value === null || value === undefined ? "Not reported" : count.format(value);

export default function UsageScreen() {
  const params = useLocalSearchParams<{ environmentId: string; missionId: string }>();
  const environment = useEnvironment(params.environmentId);
  const thread = useThread(environment?.key ?? null, params.missionId);
  const { usage } = thread;
  const total = usage.costUsd ?? 0;

  return (
    <UsageView
      spent={usage.costUsd === null ? "Not reported" : usd.format(usage.costUsd)}
      input={tokens(usage.tokens?.inputTokens)}
      output={tokens(usage.tokens?.outputTokens)}
      cacheRead={tokens(usage.tokens?.cacheReadTokens)}
      cacheWrite={tokens(usage.tokens?.cacheWriteTokens)}
      queryTime={time(usage.durationMs)}
      apiTime={time(usage.apiDurationMs)}
      partial={usage.partial}
      loading={thread.loading}
      error={thread.error}
      onRetry={thread.retry}
    >
      {usage.modelCosts.length > 0
        ? usage.modelCosts.map(({ model, costUsd }) => (
            <ModelCostView
              key={model}
              name={modelName(model)}
              cost={costUsd === null ? "Not reported" : usd.format(costUsd)}
              percent={Math.round((total > 0 && costUsd !== null ? costUsd / total : 0) * 100)}
            />
          ))
        : null}
    </UsageView>
  );
}
