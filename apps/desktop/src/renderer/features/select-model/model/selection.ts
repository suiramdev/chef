import type { EffortLevel } from "@chef/domain";
import { useEffect } from "react";

import { providerDefault, visibleModels, type VisibleModel } from "../../../entities/agent-model";
import { useDesktopState } from "../../../shared/api";
import { engineSupports, type EngineAccount } from "../../../shared/lib/engine-capabilities";
import { useEnvironmentStore } from "../../../shared/model";

export interface ModelTraits {
  effort: EffortLevel | null;
  // SAFETY: Auto defers the effort to a classifier model at run time. It is a selection state beside the real level, so an Auto thread stores no concrete EffortLevel; effort stays null while auto is true.
  auto: boolean;
}

export const defaultTraits: ModelTraits = { effort: null, auto: false };

export interface ModelChoice {
  agentAccountId: string;
  model: string | null;
}

export function supportedTraits(
  model: VisibleModel | undefined,
  traits: ModelTraits,
  autoAvailable = false,
): ModelTraits {
  const auto = traits.auto && autoAvailable && (model?.effortLevels.length ?? 0) > 0;

  return {
    auto,
    effort:
      !auto && traits.effort !== null && model?.effortLevels.includes(traits.effort)
        ? traits.effort
        : null,
  };
}

export function withEngineOptions(
  account: EngineAccount | undefined,
  model: VisibleModel,
): VisibleModel {
  return {
    ...model,
    effortLevels: engineSupports(account, "options.effort") ? model.effortLevels : [],
  };
}

export function usePiAccountModels() {
  const { view } = useDesktopState();
  const accountId =
    view.status === "ready"
      ? (view.snapshot.agentAccounts.find((account) => account.harnessId === "pi")?.id ?? null)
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
