import { fallbacksOf } from "@chef/client-runtime/model-accounts";
import { planLimit, type PlanLimit } from "@chef/client-runtime/plan-limit";
import { useEffect } from "react";

import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { useAccountModels } from "./selection";

export function usePlanLimit(
  agentAccountId: string | null,
  model: string | null,
  activity?: string,
): PlanLimit | undefined {
  const { view } = useDesktopState();
  const now = useMinuteClock();
  const catalog = useAccountModels(agentAccountId);
  const load = useEnvironmentStore((state) =>
    agentAccountId ? state.accountProviders[agentAccountId] : undefined,
  );

  const loadAccountProviders = useEnvironmentStore((state) => state.loadAccountProviders);
  const refreshAccountProviders = useEnvironmentStore((state) => state.refreshAccountProviders);

  useEffect(() => {
    if (agentAccountId) loadAccountProviders(agentAccountId);
  }, [agentAccountId, now, loadAccountProviders]);

  useEffect(() => {
    if (agentAccountId && activity) refreshAccountProviders(agentAccountId);
  }, [agentAccountId, activity, refreshAccountProviders]);

  const settings =
    view.status === "ready"
      ? view.snapshot.agentAccountSettings.find((item) => item.agentAccountId === agentAccountId)
      : undefined;

  const selected = model ?? catalog.default.id;

  return settings && selected && load?.providers
    ? planLimit(selected, load.providers.providers, fallbacksOf(settings), now)
    : undefined;
}
