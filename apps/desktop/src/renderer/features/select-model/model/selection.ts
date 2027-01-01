import {
  withEngineOptions,
  providerDefault,
  visibleModels,
} from "@chef/client-runtime/agent-models";
import { useEffect } from "react";

import { useDesktopState } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";

export interface ModelChoice {
  agentAccountId: string;
  model: string | null;
}

export function useChefAccountModels() {
  const { view } = useDesktopState();
  const accountId =
    view.status === "ready"
      ? (view.snapshot.agentAccounts.find((account) => account.harnessId === "chef")?.id ?? null)
      : null;

  const loadAccountModels = useEnvironmentStore((state) => state.loadAccountModels);
  const catalog = useAccountModels(accountId);

  useEffect(() => {
    if (accountId) loadAccountModels(accountId);
  }, [accountId, loadAccountModels]);

  return { accountId, catalog };
}

export function useAccountModels(agentAccountId: string | null) {
  const { view } = useDesktopState();
  const { accountModels } = useEnvironmentStore();
  const load = agentAccountId ? accountModels[agentAccountId] : undefined;
  const settings =
    view.status === "ready" && agentAccountId
      ? view.snapshot.agentAccountSettings.find((item) => item.agentAccountId === agentAccountId)
      : undefined;

  const account =
    view.status === "ready" && agentAccountId
      ? view.snapshot.agentAccounts.find((item) => item.id === agentAccountId)
      : undefined;

  const all = agentAccountId
    ? visibleModels(load?.models, settings?.models ?? []).map((model) =>
        withEngineOptions(account, model),
      )
    : [];

  return {
    all,
    loaded: load?.models !== undefined && !load.loading,
    default: providerDefault(load?.models, settings, all),
    // SAFETY: Auto effort is only offered when this account can reach a configured classifier model, reported by the daemon alongside the model catalog.
    hasClassifier: load?.models?.hasClassifier ?? false,
  };
}
