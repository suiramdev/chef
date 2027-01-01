import { supportedTraits, type ModelTraits } from "@chef/client-runtime/agent-models";
import type { ProjectModel } from "@chef/domain";
import { useEffect } from "react";

import { useDesktopState } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { useAccountModels } from "./selection";

export type ProjectModelState =
  | { status: "loading" }
  | { status: "unavailable"; name: string }
  | { status: "ready"; traits: ModelTraits };

export function useProjectModel(saved: ProjectModel | null): ProjectModelState | null {
  const { view } = useDesktopState();
  const { accountStatuses, accountModels, loadAccounts, loadAccountModels } = useEnvironmentStore();
  const accountId = saved?.agentAccountId ?? null;
  const catalog = useAccountModels(accountId);
  const known =
    view.status === "ready" && view.snapshot.agentAccounts.some(({ id }) => id === accountId);

  useEffect(() => {
    if (accountId === null || !known) return;
    loadAccounts();
    loadAccountModels(accountId);
  }, [accountId, known, loadAccounts, loadAccountModels]);

  if (saved === null) return null;

  const model = catalog.all.find((item) => item.id === saved.model);
  const unavailable = { status: "unavailable", name: model?.name ?? saved.model } as const;

  if (!known) return unavailable;

  const account = accountStatuses[saved.agentAccountId];
  const models = accountModels[saved.agentAccountId];

  if (account?.error || models?.error) return unavailable;
  if (!account?.status || !models?.models) return { status: "loading" };

  if (!model?.enabled || !account.status.available || account.status.authentication === "required")
    return unavailable;

  return {
    status: "ready",
    traits: supportedTraits(
      model,
      { effort: saved.effort, auto: saved.effortAuto },
      catalog.hasClassifier,
    ),
  };
}
