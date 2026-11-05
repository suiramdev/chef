import type { SnapshotAgentAccount } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import {
  ModelPicker,
  type ModelPickerModel,
  type ModelPickerProvider,
  type ModelPickerTriggerProps,
} from "@chef/ui/components/model-picker";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  modelPreferences,
  providerDefault,
  visibleModels,
  type VisibleModel,
} from "../../../entities/agent-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { HarnessIcon } from "../../../shared/ui/harness-icon";
import { harnessName, providerState } from "../model/provider-state";
import type { ModelChoice } from "../model/selection";

export function ModelSelector({
  value,
  onValueChange,
  lockedAccountId,
  placeholder,
  disabled = false,
  triggerProps,
  accountFilter,
}: {
  value: ModelChoice | null;
  onValueChange(choice: ModelChoice, model: VisibleModel | undefined): void;
  lockedAccountId?: string | null;
  placeholder: string;
  disabled?: boolean;
  triggerProps?: ModelPickerTriggerProps;
  accountFilter?: (account: SnapshotAgentAccount) => boolean;
}) {
  const { view } = useDesktopState();
  const { accountStatuses, accountModels, loadAccountModels, refreshAccounts } =
    useEnvironmentStore();

  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const snapshotAccounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const accounts = accountFilter ? snapshotAccounts.filter(accountFilter) : snapshotAccounts;
  const settings = view.status === "ready" ? view.snapshot.agentAccountSettings : [];
  const checked = lockedAccountId === undefined;
  const states = new Map(
    accounts.map((account) => [
      account.id,
      providerState(account, accountStatuses[account.id], checked),
    ]),
  );

  const catalogs = new Map(
    accounts.map((account) => [
      account.id,
      visibleModels(
        accountModels[account.id]?.models,
        settings.find((item) => item.agentAccountId === account.id)?.models ?? [],
      ),
    ]),
  );

  const defaults = new Map(
    accounts.map((account) => [
      account.id,
      providerDefault(
        accountModels[account.id]?.models,
        settings.find((item) => item.agentAccountId === account.id),
        catalogs.get(account.id) ?? [],
      ),
    ]),
  );

  const providers: ModelPickerProvider[] = accounts.map((account) => {
    const fallback = defaults.get(account.id);

    return {
      id: account.id,
      name: accounts.some((other) => other.id !== account.id && other.name === account.name)
        ? `${account.name} · ${harnessName(account)}`
        : account.name,
      icon: <HarnessIcon harnessId={account.harnessId} />,
      ...states.get(account.id),
      defaultModel: fallback?.id
        ? {
            name: fallback.model?.name ?? fallback.id,
            description: fallback.configured
              ? "Default set in Provider settings"
              : `Use ${harnessName(account)}'s default model`,
          }
        : undefined,
    };
  });

  const models: ModelPickerModel[] = accounts.flatMap((account) => {
    const enabled = (catalogs.get(account.id) ?? []).filter((item) => item.enabled);

    return [
      ...enabled.filter((item) => item.favorite),
      ...enabled.filter((item) => !item.favorite),
    ].map((item) => ({
      id: item.id,
      providerId: account.id,
      name: item.name,
      description: item.description || undefined,
      favorite: item.favorite,
      badges: item.custom ? ["Custom"] : undefined,
    }));
  });

  const wanted = accounts
    .filter(
      (account) =>
        account.id === value?.agentAccountId ||
        (open && lockedAccountId === undefined && !states.get(account.id)?.disabled),
    )
    .map((account) => account.id)
    .join(" ");

  useEffect(() => {
    for (const id of wanted.split(" ").filter(Boolean)) loadAccountModels(id);
  }, [wanted, loadAccountModels]);

  async function favorite(model: ModelPickerModel, next: boolean) {
    const current = catalogs.get(model.providerId) ?? [];

    try {
      await desktop.request({
        type: "set-agent-account-models",
        agentAccountId: model.providerId,
        models: modelPreferences(
          current.map((item) => (item.id === model.id ? { ...item, favorite: next } : item)),
        ),
      });
    } catch (cause) {
      toast.error(`Couldn't update favorite models. ${userMessage(cause)}`);
    }
  }

  return (
    <ModelPicker
      providers={providers}
      models={models}
      value={value ? { providerId: value.agentAccountId, modelId: value.model } : null}
      onValueChange={(next) =>
        onValueChange(
          { agentAccountId: next.providerId, model: next.modelId },
          next.modelId === null
            ? defaults.get(next.providerId)?.model
            : catalogs.get(next.providerId)?.find((item) => item.id === next.modelId),
        )
      }
      onFavoriteChange={(model, next) => void favorite(model, next)}
      lockedProviderId={lockedAccountId ?? null}
      loadingProviderIds={accounts
        .filter((account) => accountModels[account.id]?.loading)
        .map((account) => account.id)}
      placeholder={placeholder}
      disabled={disabled}
      open={open}
      onOpenChange={setOpen}
      triggerProps={
        value ? triggerProps : { "aria-label": `Model: ${placeholder}`, ...triggerProps }
      }
      onAddProvider={
        lockedAccountId === undefined
          ? () => void navigate({ to: "/settings/accounts", search: { add: true } })
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" size="sm" render={<Link to="/settings/accounts" />}>
            Provider settings
          </Button>
          {lockedAccountId === undefined && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={accounts.some((account) => accountStatuses[account.id]?.loading)}
              onClick={() => {
                setOpen(false);
                refreshAccounts();
              }}
            >
              Refresh providers
            </Button>
          )}
        </>
      }
    />
  );
}
