import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconKey } from "@pixilui/icons/react/key";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { fallbacksOf, routeOf } from "../../../entities/agent-model";
import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { modelOrder } from "../model/model-accounts";
import { AccountModelsSettings } from "./AccountModelsSettings";
import { AddAccountDialog, type AccountDialogTarget } from "./AddAccountDialog";
import { ModelExtras } from "./ModelExtras";
import { ModelOrder } from "./ModelOrder";
import { ProviderAccounts } from "./ProviderAccounts";
import { QuotaPolicy } from "./QuotaPolicy";
import { SettingsCard, SettingsPage } from "./SettingsLayout";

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

  return (
    <SettingsPage
      title="Models"
      description="What Chef runs on, and what it switches to when a quota runs out."
      actions={
        providers &&
        connected?.length !== 0 && (
          <Button type="button" onClick={() => setDialog({ kind: "add", providerId: undefined })}>
            <IconAdd aria-hidden="true" data-icon="inline-start" />
            Add account
          </Button>
        )
      }
    >
      {!agentAccountId || !settings ? (
        <p className="text-sm text-muted-foreground">Models aren't available on this server.</p>
      ) : !providers || !connected ? (
        load?.error ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">Unable to load your accounts. {load.error}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={load.loading}
              onClick={() => refreshAccountProviders(agentAccountId)}
            >
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" className="text-sm">
            <LoadingText>Loading your accounts…</LoadingText>
          </p>
        )
      ) : connected.length === 0 ? (
        <SettingsCard>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconKey aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>Connect your first account</EmptyTitle>
              <EmptyDescription>
                Sign in to a plan you already pay for, or add an API key.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                type="button"
                onClick={() => setDialog({ kind: "add", providerId: undefined })}
              >
                <IconAdd aria-hidden="true" data-icon="inline-start" />
                Add account
              </Button>
            </EmptyContent>
          </Empty>
        </SettingsCard>
      ) : (
        <>
          <ModelOrder settings={settings} providers={providers} />
          <QuotaPolicy settings={settings} />
          <ProviderAccounts
            agentAccountId={agentAccountId}
            providers={connected}
            inUse={current?.account?.id}
            onAdd={(providerId) => setDialog({ kind: "add", providerId })}
            onSignIn={(provider, account) => setDialog({ kind: "sign-in", provider, account })}
          />
          <ModelExtras settings={settings} catalog={catalog} />
        </>
      )}
      {dialog && agentAccountId && providers && (
        <AddAccountDialog
          agentAccountId={agentAccountId}
          providers={providers}
          target={dialog}
          onClose={closeDialog}
        />
      )}
    </SettingsPage>
  );
}

const hasAccounts = ({ accounts }: { accounts?: ReadonlyArray<object> | undefined }) =>
  (accounts?.length ?? 0) > 0;

export function AvailableModelsSettings() {
  const { agentAccountId, settings } = useModelsAccount();

  if (!agentAccountId || !settings) return null;

  return (
    <SettingsPage
      back={
        <Button variant="ghost" size="sm" render={<Link to="/settings/models" />}>
          <IconArrowLeft aria-hidden="true" data-icon="inline-start" />
          Models
        </Button>
      }
      title="Available models"
      description="Choose which models appear in the model picker, their order and your favorites."
    >
      <AccountModelsSettings agentAccountId={agentAccountId} settings={settings} />
    </SettingsPage>
  );
}
