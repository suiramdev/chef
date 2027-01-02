import {
  modelPreferences,
  providerDefault,
  visibleModels,
  type VisibleModel,
  defaultTraits,
  supportedTraits,
  withEngineOptions,
  type ModelTraits,
} from "@chef/client-runtime/agent-models";
import type { SnapshotAgentAccount } from "@chef/protocol";
import {
  ModelPicker,
  type ModelPickerModel,
  type ModelPickerProvider,
  type ModelPickerTriggerProps,
} from "@chef/ui/components/model-picker";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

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
import { type ModelChoice } from "../model/selection";
import { EffortOption, effortLabel, effortStops, effortTraits } from "./EffortOption";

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
  defaultOption,
  exclude,
  open: controlledOpen,
  onOpenChange,
}: {
  value: ModelChoice | null;
  // SAFETY: surfaces that set reasoning elsewhere (agent settings) omit traits, so the picker shows no effort option.
  traits?: ModelTraits;
  // SAFETY: a surface that cannot apply Auto (e.g. Ask AI drafts, which store no effortAuto) sets this false so Auto is never offered or kept.
  allowAuto?: boolean;
  onValueChange(choice: ModelChoice, model: VisibleModel | undefined, traits: ModelTraits): void;
  lockedAccountId?: string | null;
  placeholder: string;
  disabled?: boolean;
  triggerProps?: ModelPickerTriggerProps;
  accountFilter?: (account: SnapshotAgentAccount) => boolean;
  defaultOption?: { label: string; name?: string };
  exclude?: ReadonlyArray<string>;
  open?: boolean;
  onOpenChange?(open: boolean): void;
}) {
  const { view, server } = useDesktopState();
  const {
    accountStatuses,
    loadAccounts,
    accountModels,
    loadAccountModels,
    accountProviders,
    loadAccountProviders,
  } = useEnvironmentStore();

  const navigate = useNavigate();
  const onModelSettings = useLocation({
    select: (location) => location.pathname === "/settings/models",
  });

  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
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
        (item.enabled && !exclude?.includes(item.id)) ||
        (value?.agentAccountId === agentAccountId && item.id === value.model),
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

  const autoAvailable = (agentAccountId: string) =>
    allowAuto && (accountModels[agentAccountId]?.models?.hasClassifier ?? false);

  // SAFETY: Default carries the account's default level only on the Default row; an explicit model starts from no level.
  const reasoningDefaults = (choice: ModelChoice) => {
    const fallback = defaults.get(choice.agentAccountId);

    return choice.model === null && fallback
      ? { effort: fallback.effort, auto: fallback.effortAuto }
      : { effort: null, auto: false };
  };

  const rowEffort = (choice: ModelChoice, model: VisibleModel | undefined) => {
    if (!traits) return undefined;
    const auto = autoAvailable(choice.agentAccountId);
    const label = effortLabel(
      model,
      supportedTraits(model, traits, auto),
      reasoningDefaults(choice),
      auto,
    );

    return label === "Default" ? undefined : label;
  };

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
      defaultOption: entry.carriesDefault && exclude === undefined,
      defaultModel: {
        name: defaultOption
          ? defaultOption.name
          : (fallback?.model?.name ?? fallback?.id ?? undefined),
        detail: rowEffort({ agentAccountId: account.id, model: null }, fallback?.model),
      },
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
        detail: rowEffort({ agentAccountId: account.id, model: item.id }, item),
        favorite: item.favorite,
      };
    });
  });

  useEffect(() => {
    if (open && checked) loadAccounts();
  }, [open, checked, loadAccounts]);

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

  async function reorderFavorites(favorites: ReadonlyArray<ModelPickerModel>) {
    try {
      for (const [agentAccountId, current] of catalogs) {
        const moved = favorites
          .filter((model) => entryById.get(model.providerId)?.agentAccountId === agentAccountId)
          .flatMap((model) => current.find((item) => item.id === model.id) ?? []);

        if (moved.length < 2) continue;
        const slots = new Set(moved.map((item) => item.id));
        const queue = moved.values();

        await desktop.request({
          type: "set-agent-account-models",
          agentAccountId,
          models: modelPreferences(
            current.map((item) => (slots.has(item.id) ? (queue.next().value ?? item) : item)),
          ),
        });
      }
    } catch (cause) {
      toast.error(`Couldn't reorder favorite models. ${userMessage(cause)}`);
    }
  }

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

  const selected = value ? resolve(choiceEntryId(value, entries), value.model) : undefined;
  const effort =
    selected && traits && selected.model && selected.model.effortLevels.length > 0
      ? {
          model: selected.model,
          value: traits,
          defaults: reasoningDefaults(selected.choice),
          autoAvailable: autoAvailable(selected.choice.agentAccountId),
          allowAuto,
          onValueChange: (next: ModelTraits) =>
            onValueChange(selected.choice, selected.model, next),
        }
      : undefined;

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
        effort && effortLabel(effort.model, effort.value, effort.defaults, effort.autoAvailable)
      }
      options={effort && <EffortOption {...effort} />}
      onCycleEffort={
        effort &&
        (() => {
          const { stops, index } = effortStops(effort);
          effort.onValueChange(effortTraits(stops[(index + 1) % stops.length] ?? "default"));
        })
      }
      onFavoritesReorder={reorderFavorites}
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
      defaultModelLabel={defaultOption?.label}
      placeholder={placeholder}
      disabled={disabled}
      open={open}
      onOpenChange={onOpenChange ?? setOwnOpen}
      triggerProps={
        value ? triggerProps : { "aria-label": `Model: ${placeholder}`, ...triggerProps }
      }
      onAddModels={
        server
          ? undefined
          : () =>
              void navigate({
                to: models.length === 0 ? "/settings/models" : "/settings/models/available",
              })
      }
      onEdit={
        server || onModelSettings ? undefined : () => void navigate({ to: "/settings/models" })
      }
    />
  );
}
