import {
  autoEffortLabel,
  effortLabels,
  type ModelTraits,
  providerDefault,
  type ProviderDefault,
  visibleModels,
  type VisibleModel,
  withEngineOptions,
} from "@chef/client-runtime/agent-models";
import type { AgentAccountSettings, EffortLevel } from "@chef/domain";
import type { SnapshotAgentAccount } from "@chef/protocol";
import { useMemo } from "react";

import type { EnvironmentView } from "./environments";
import { useRemote } from "./remote";

export type ModelCatalog = {
  readonly account: SnapshotAgentAccount | null;
  readonly settings: AgentAccountSettings | null;
  readonly models: ReadonlyArray<VisibleModel>;
  readonly standard: ProviderDefault;
  readonly hasClassifier: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refresh: () => Promise<void>;
};

export function useModels(environment: EnvironmentView | null): ModelCatalog {
  const snapshot = environment?.snapshot ?? null;
  const account = snapshot?.agentAccounts[0] ?? null;
  const settings =
    snapshot?.agentAccountSettings.find((entry) => entry.agentAccountId === account?.id) ?? null;

  const remote = useRemote(
    environment?.key,
    account ? { type: "agent-account-models", agentAccountId: account.id } : null,
    "agent-account-models",
    { timeoutMs: 30_000 },
  );

  const catalog = remote.value?.models;

  return useMemo(() => {
    const models = visibleModels(catalog, settings?.models ?? []).map((model) =>
      withEngineOptions(account ?? undefined, model),
    );

    return {
      account,
      settings,
      models,
      standard: providerDefault(catalog, settings ?? undefined, models),
      hasClassifier: catalog?.hasClassifier ?? false,
      loading: remote.loading && !catalog,
      error: remote.error,
      refresh: remote.refresh,
    };
  }, [account, catalog, remote.error, remote.loading, remote.refresh, settings]);
}

export const modelLabel = (catalog: ModelCatalog, id: string | null): string => {
  const wanted = id ?? catalog.standard.id;

  return (
    catalog.models.find((model) => model.id === wanted)?.name ??
    wanted?.slice(wanted.indexOf("/") + 1) ??
    "Default model"
  );
};

export function effortText(effort: EffortLevel | "auto" | null): string | null {
  if (effort === "auto") return autoEffortLabel;

  return effort === null ? null : effortLabels[effort];
}

export const traitsText = ({ auto, effort }: ModelTraits): string | null =>
  effortText(auto ? "auto" : effort);

export const providerIdOf = (model: string | null): string => model?.split("/")[0] ?? "";
