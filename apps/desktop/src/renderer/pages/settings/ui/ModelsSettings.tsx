import { fallbacksOf, modelOrder, routeOf } from "@chef/client-runtime/model-accounts";
import { installUrl, isInstalled, suggestedFirst } from "@chef/client-runtime/provider-setup";
import { useCallback, useEffect, useState } from "react";

import {
  AddAccountDialog,
  InstallAgentLink,
  type AccountDialogTarget,
} from "../../../features/connect-provider";
import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { ProviderMark } from "../../../shared/ui/provider-logo";
import { SettingsRow } from "../../../shared/ui/settings-card";
import { AccountModelsSettings } from "./AccountModelsSettings";
import { CustomAgents } from "./CustomAgents";
import { ModelExtras } from "./ModelExtras";
import { ModelOrder } from "./ModelOrder";
import {
  AccountsError,
  AccountsLoading,
  AvailableModelsView,
  ModelsSettingsView,
  ModelsUnavailable,
  NoAccounts,
  NoAgents,
} from "./ModelsSettingsView";
import { ProviderAccounts } from "./ProviderAccounts";
import { QuotaPolicy } from "./QuotaPolicy";

const usageFreshFor = 5 * 60_000;

function useModelsAccount() {
  const { view } = useDesktopState();
  const agentAccountId =
    view.status === "ready" ? (view.snapshot.agentAccounts[0]?.id ?? null) : null;

  const settings =
    view.status === "ready"
      ? view.snapshot.agentAccountSettings.find((item) => item.agentAccountId === agentAccountId)
      : undefined;

  return { ready: view.status === "ready", agentAccountId, settings };
}

export function ModelsSettings() {
  const { ready, agentAccountId, settings } = useModelsAccount();
  const load = useEnvironmentStore((state) =>
    agentAccountId ? state.accountProviders[agentAccountId] : undefined,
  );

  const catalog = useEnvironmentStore((state) =>
    agentAccountId ? state.accountModels[agentAccountId]?.models : undefined,
  );

  const refreshAccountProviders = useEnvironmentStore((state) => state.refreshAccountProviders);
  const loadAccountModels = useEnvironmentStore((state) => state.loadAccountModels);
  const refreshAccounts = useEnvironmentStore((state) => state.refreshAccounts);
  const changeProviders = useEnvironmentStore((state) => state.changeProviders);
  const now = useMinuteClock();
  const [dialog, setDialog] = useState<AccountDialogTarget>();
  const closeDialog = useCallback(() => setDialog(undefined), []);

  useEffect(() => {
    if (!agentAccountId) return;
    refreshAccounts();
    loadAccountModels(agentAccountId);
  }, [agentAccountId, refreshAccounts, loadAccountModels]);

  useEffect(() => {
    if (agentAccountId) refreshAccountProviders(agentAccountId);
  }, [agentAccountId, now, refreshAccountProviders]);

  const providers = load?.providers?.providers;
  const stale =
    providers?.some(({ accounts }) =>
      accounts?.some(
        ({ method, state, usage }) =>
          method === "oauth" &&
          state !== "paused" &&
          state !== "signed-out" &&
          now - (usage?.readAt ?? 0) > usageFreshFor,
      ),
    ) ?? false;

  useEffect(() => {
    if (agentAccountId && stale)
      void changeProviders({ type: "refresh-provider-usage", agentAccountId }).catch(
        () => undefined,
      );
  }, [agentAccountId, stale, changeProviders]);

  if (!ready) return null;

  const connected = providers?.filter((provider) => provider.configured || hasAccounts(provider));
  const fallbacks = settings && fallbacksOf(settings);
  const current =
    settings && fallbacks && providers
      ? modelOrder(settings)
          .slice(0, fallbacks.switchModels ? undefined : 1)
          .map(({ id }) => routeOf(id, providers, fallbacks))
          .find(({ usable }) => usable)
      : undefined;

  const builtIn = providers?.filter(({ custom }) => !custom) ?? [];
  const shared = connected?.filter(({ custom }) => !custom) ?? [];

  const addAccount = () => setDialog({ kind: "add", providerId: undefined });

  return (
    <ModelsSettingsView
      onAdd={providers && connected?.length !== 0 ? addAccount : undefined}
      dialog={
        dialog &&
        agentAccountId &&
        providers && (
          <AddAccountDialog
            agentAccountId={agentAccountId}
            providers={providers}
            target={dialog}
            onClose={closeDialog}
          />
        )
      }
    >
      {!agentAccountId || !settings ? (
        <ModelsUnavailable />
      ) : !providers || !connected ? (
        load?.error ? (
          <AccountsError
            message={load.error}
            loading={load.loading}
            onRetry={() => refreshAccountProviders(agentAccountId)}
          />
        ) : (
          <AccountsLoading />
        )
      ) : connected.length === 0 && !providers.some(isInstalled) ? (
        <NoAgents
          checking={load?.loading ?? false}
          onCheck={() => refreshAccountProviders(agentAccountId)}
        >
          {[...suggestedFirst(builtIn).shown, ...suggestedFirst(builtIn).more].map((provider) => {
            const url = installUrl(provider);

            return (
              <SettingsRow
                key={provider.id}
                icon={<ProviderMark providerId={provider.id} name={provider.name} />}
                title={provider.name}
              >
                {url && <InstallAgentLink name={provider.name} url={url} />}
              </SettingsRow>
            );
          })}
        </NoAgents>
      ) : connected.length === 0 ? (
        <NoAccounts onAdd={addAccount} />
      ) : (
        <>
          <ModelOrder settings={settings} providers={providers} />
          <QuotaPolicy settings={settings} />
          {shared.length > 0 && (
            <ProviderAccounts
              agentAccountId={agentAccountId}
              providers={shared}
              inUse={current?.account?.id}
              onAdd={(providerId) => setDialog({ kind: "add", providerId })}
              onSignIn={(provider, account) => setDialog({ kind: "sign-in", provider, account })}
            />
          )}
          <ModelExtras settings={settings} catalog={catalog} />
        </>
      )}
      {agentAccountId && settings && providers && (
        <CustomAgents agentAccountId={agentAccountId} providers={providers} />
      )}
    </ModelsSettingsView>
  );
}

const hasAccounts = ({ accounts }: { accounts?: ReadonlyArray<object> | undefined }) =>
  (accounts?.length ?? 0) > 0;

export function AvailableModelsSettings() {
  const { agentAccountId, settings } = useModelsAccount();

  if (!agentAccountId || !settings) return null;

  return (
    <AvailableModelsView>
      <AccountModelsSettings agentAccountId={agentAccountId} settings={settings} />
    </AvailableModelsView>
  );
}
