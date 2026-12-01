import type { SnapshotAgentAccount } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import {
  ModelPicker,
  type ModelPickerModel,
  type ModelPickerProvider,
  type ModelPickerTriggerProps,
  type ModelPickerValue,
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
import { ProviderMark } from "../../../shared/ui/provider-logo";
import {
  accountProviderEntries,
  choiceEntryId,
  modelProviderId,
  providerEntryId,
} from "../model/provider-entries";
import { harnessName, providerState } from "../model/provider-state";
import {
  defaultTraits,
  supportedTraits,
  withEngineOptions,
  type ModelChoice,
  type ModelTraits,
} from "../model/selection";
import { ReasoningPane, reasoningLabel } from "./ReasoningPane";

export function ModelSelector({
  value,
  traits,
  allowAuto = true,
  onValueChange,
  lockedAccountId,
  placeholder,
  disabled = false,
  triggerProps,
  accountFilter,
}: {
  value: ModelChoice | null;
  // SAFETY: surfaces that set reasoning elsewhere (agent settings) omit traits, so the picker shows no reasoning pane.
  traits?: ModelTraits;
  // SAFETY: a surface that cannot apply Auto (e.g. Ask AI drafts, which store no effortAuto) sets this false so Auto is never offered or kept.
  allowAuto?: boolean;
  onValueChange(choice: ModelChoice, model: VisibleModel | undefined, traits: ModelTraits): void;
  lockedAccountId?: string | null;
  placeholder: string;
  disabled?: boolean;
  triggerProps?: ModelPickerTriggerProps;
  accountFilter?: (account: SnapshotAgentAccount) => boolean;
}) {
  const { view } = useDesktopState();
  const {
    accountStatuses,
    accountModels,
    loadAccountModels,
    accountProviders,
    loadAccountProviders,
    refreshAccounts,
  } = useEnvironmentStore();

  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const snapshotAccounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const accounts = accountFilter ? snapshotAccounts.filter(accountFilter) : snapshotAccounts;
  const settings = view.status === "ready" ? view.snapshot.agentAccountSettings : [];
  const checked = lockedAccountId === undefined;
  const states = new Map(
    accounts.map((account) => [account.id, providerState(accountStatuses[account.id], checked)]),
  );

  const catalogs = new Map(
    accounts.map((account) => [
      account.id,
      visibleModels(
        accountModels[account.id]?.models,
        settings.find((item) => item.agentAccountId === account.id)?.models ?? [],
      ).map((model) => withEngineOptions(account, model)),
    ]),
  );

  // SAFETY: a chosen model that was later disabled stays listed, so its provider keeps an entry and the trigger keeps its name and logo.
  const shown = (agentAccountId: string) =>
    (catalogs.get(agentAccountId) ?? []).filter(
      (item) =>
        item.enabled || (value?.agentAccountId === agentAccountId && item.id === value.model),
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

  const entries = accounts.flatMap((account) =>
    accountProviderEntries(account.id, shown(account.id), defaults.get(account.id)?.id ?? null),
  );

  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const names = new Map(
    entries.map((entry) => [
      entry.id,
      entry.modelProviderId === null
        ? (accountById.get(entry.agentAccountId)?.name ?? entry.agentAccountId)
        : (accountProviders[entry.agentAccountId]?.providers?.providers.find(
            (provider) => provider.id === entry.modelProviderId,
          )?.name ?? entry.modelProviderId),
    ]),
  );

  const providers: ModelPickerProvider[] = entries.flatMap((entry) => {
    const account = accountById.get(entry.agentAccountId);

    if (!account) return [];
    const name = names.get(entry.id) ?? entry.id;
    const fallback = entry.carriesDefault ? defaults.get(account.id) : undefined;
    const shared = entries.some((other) => other.id !== entry.id && names.get(other.id) === name);

    return {
      id: entry.id,
      name: shared
        ? `${name} · ${entry.modelProviderId === null ? harnessName(account.harnessId) : account.name}`
        : name,
      icon:
        entry.modelProviderId === null ? (
          <HarnessIcon harnessId={account.harnessId} />
        ) : (
          <ProviderMark providerId={entry.modelProviderId} name={name} />
        ),
      ...states.get(account.id),
      defaultOption: entry.carriesDefault,
      defaultModel: fallback?.id
        ? {
            name: fallback.model?.name ?? fallback.id,
            description: fallback.configured
              ? "Default set in Model settings"
              : `Use ${harnessName(account.harnessId)}'s default model`,
          }
        : undefined,
    };
  });

  const models: ModelPickerModel[] = accounts.flatMap((account) => {
    const enabled = shown(account.id);

    return [
      ...enabled.filter((item) => item.favorite),
      ...enabled.filter((item) => !item.favorite),
    ].map((item) => {
      const provider = modelProviderId(item.id);

      return {
        id: item.id,
        providerId: providerEntryId(account.id, provider),
        name: item.name,
        description:
          item.description && item.description !== provider ? item.description : undefined,
        favorite: item.favorite,
        badges: item.custom ? ["Custom"] : undefined,
      };
    });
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
    for (const id of wanted.split(" ").filter(Boolean)) {
      loadAccountModels(id);
      loadAccountProviders(id);
    }
  }, [wanted, loadAccountModels, loadAccountProviders]);

  async function favorite(model: ModelPickerModel, next: boolean) {
    const agentAccountId = entryById.get(model.providerId)?.agentAccountId;

    if (!agentAccountId) return;
    const current = catalogs.get(agentAccountId) ?? [];

    try {
      await desktop.request({
        type: "set-agent-account-models",
        agentAccountId,
        models: modelPreferences(
          current.map((item) => (item.id === model.id ? { ...item, favorite: next } : item)),
        ),
      });
    } catch (cause) {
      toast.error(`Couldn't update favorite models. ${userMessage(cause)}`);
    }
  }

  const autoAvailable = (agentAccountId: string) =>
    allowAuto && (accountModels[agentAccountId]?.models?.hasClassifier ?? false);

  // SAFETY: Default carries the account's default level only on the Default row; an explicit model starts from no level.
  const reasoningDefaults = (choice: ModelChoice) => {
    const fallback = defaults.get(choice.agentAccountId);

    return choice.model === null && fallback
      ? { effort: fallback.effort, auto: fallback.effortAuto }
      : { effort: null, auto: false };
  };

  const resolve = (providerId: string, modelId: string | null) => {
    const agentAccountId = entryById.get(providerId)?.agentAccountId;

    if (!agentAccountId) return undefined;
    const choice: ModelChoice = { agentAccountId, model: modelId };

    return {
      choice,
      model:
        modelId === null
          ? defaults.get(agentAccountId)?.model
          : catalogs.get(agentAccountId)?.find((item) => item.id === modelId),
    };
  };

  const isSelected = (choice: ModelChoice) =>
    value?.agentAccountId === choice.agentAccountId && value.model === choice.model;

  const selected = value ? resolve(choiceEntryId(value, entries), value.model) : undefined;

  return (
    <ModelPicker
      providers={providers}
      models={models}
      value={value ? { providerId: choiceEntryId(value, entries), modelId: value.model } : null}
      onValueChange={(next) => {
        const row = resolve(next.providerId, next.modelId);

        if (!row) return;
        onValueChange(
          row.choice,
          row.model,
          supportedTraits(
            row.model,
            traits ?? defaultTraits,
            autoAvailable(row.choice.agentAccountId),
          ),
        );
      }}
      triggerDetail={
        selected && traits
          ? reasoningLabel(
              selected.model,
              traits,
              reasoningDefaults(selected.choice),
              autoAvailable(selected.choice.agentAccountId),
            )
          : undefined
      }
      renderDetail={
        traits
          ? (next: ModelPickerValue) => {
              const row = resolve(next.providerId, next.modelId);

              if (!row) return null;
              const auto = autoAvailable(row.choice.agentAccountId);
              const rowTraits = isSelected(row.choice)
                ? traits
                : supportedTraits(row.model, traits, auto);

              const providerEntry = providers.find((entry) => entry.id === next.providerId);

              return (
                <ReasoningPane
                  name={row.model?.name ?? (next.modelId === null ? "Default model" : next.modelId)}
                  icon={providerEntry?.icon}
                  model={row.model}
                  value={rowTraits}
                  defaults={reasoningDefaults(row.choice)}
                  autoAvailable={auto}
                  allowAuto={allowAuto}
                  disabled={disabled}
                  onValueChange={(nextTraits) => onValueChange(row.choice, row.model, nextTraits)}
                />
              );
            }
          : undefined
      }
      onFavoriteChange={(model, next) => void favorite(model, next)}
      lockedProviderIds={
        lockedAccountId
          ? entries
              .filter((entry) => entry.agentAccountId === lockedAccountId)
              .map((entry) => entry.id)
          : null
      }
      loadingProviderIds={entries
        .filter((entry) => accountModels[entry.agentAccountId]?.loading)
        .map((entry) => entry.id)}
      placeholder={placeholder}
      disabled={disabled}
      open={open}
      onOpenChange={setOpen}
      triggerProps={
        value ? triggerProps : { "aria-label": `Model: ${placeholder}`, ...triggerProps }
      }
      onAddProvider={
        lockedAccountId === undefined
          ? () => void navigate({ to: "/settings/models/connections" })
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" size="sm" render={<Link to="/settings/models" />}>
            Model settings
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
