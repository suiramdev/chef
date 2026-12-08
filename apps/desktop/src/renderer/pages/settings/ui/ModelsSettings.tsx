import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconBrain } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBrain";
import { IconKey1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconKey1";
import type { AgentAccount, AgentAccountSettings } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { visibleModels } from "../../../entities/agent-model";
import { harnessName } from "../../../features/select-model";
import { useDesktopState } from "../../../shared/api";
import { type EngineAccount } from "../../../shared/lib/engine-capabilities";
import { plural } from "../../../shared/lib/plural";
import { useEnvironmentStore } from "../../../shared/model";
import { releaseNumber } from "../lib/tools";
import { AccountDefaultSettings } from "./AccountDefaultSettings";
import { AccountModelsSettings } from "./AccountModelsSettings";
import { PiModelProviders } from "./PiModelProviders";
import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  SettingsSection,
  settingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

type ModelsAccount = {
  account: AgentAccount & EngineAccount;
  settings: AgentAccountSettings | undefined;
  message: string | undefined;
};

function ModelsPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: (account: ModelsAccount) => ReactNode;
}) {
  const { view } = useDesktopState();
  const {
    accountStatuses,
    loadAccounts,
    refreshAccounts,
    accountModels,
    loadAccountModels,
    refreshAccountModels,
    accountProviders,
    refreshAccountProviders,
  } = useEnvironmentStore();

  const accounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const account = accounts[0];
  const load = account ? accountStatuses[account.id] : undefined;
  const checking = !load || load.loading;

  // SAFETY: every snapshot re-checks stale account statuses; unchanged accounts keep their identity, so the snapshot itself is the trigger.
  useEffect(() => {
    loadAccounts();
  }, [view, loadAccounts]);

  useEffect(() => {
    if (account) loadAccountModels(account.id);
  }, [account?.id, loadAccountModels]);

  if (view.status !== "ready") return null;

  const settings = account
    ? view.snapshot.agentAccountSettings.find((item) => item.agentAccountId === account.id)
    : undefined;

  const version = load?.status?.version;
  const release = version ? releaseNumber(version) : null;

  return (
    <SettingsPage
      eyebrow="Models"
      title={title}
      description={
        <>
          {description}
          {version && ` Pi ${release ? `v${release}` : version}.`}
        </>
      }
      actions={
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Refresh models"
          title="Refresh models"
          disabled={checking}
          onClick={() => {
            refreshAccounts();

            if (!account) return;
            if (accountModels[account.id] !== undefined) refreshAccountModels(account.id);
            if (accountProviders[account.id] !== undefined) refreshAccountProviders(account.id);
          }}
        >
          <IconArrowRotateClockwise aria-hidden="true" />
        </Button>
      }
    >
      {!account ? (
        <p className="text-sm text-muted-foreground">Pi is not available.</p>
      ) : checking ? (
        <p role="status" className="text-sm">
          <ThinkingShimmer>Checking connection…</ThinkingShimmer>
        </p>
      ) : (
        load.error && (
          <p role="alert" className="text-sm">
            {load.error} Refresh models to try again.
          </p>
        )
      )}
      {account && children({ account, settings, message: load?.status?.message ?? undefined })}
    </SettingsPage>
  );
}

export function ModelDefaultsSettings() {
  return (
    <ModelsPage
      title="Defaults"
      description="The model and effort new conversations start with, and the model that names them."
    >
      {({ account, settings }) => (
        <>
          <ModelsOverview agentAccountId={account.id} settings={settings} />
          {settings && (
            <AccountDefaultSettings
              account={account}
              harness={harnessName(account.harnessId)}
              settings={settings}
            />
          )}
        </>
      )}
    </ModelsPage>
  );
}

export function AvailableModelsSettings() {
  return (
    <ModelsPage
      title="Available models"
      description="Choose which models appear in the model picker, their order and your favorites."
    >
      {({ account, settings }) =>
        settings && <AccountModelsSettings agentAccountId={account.id} settings={settings} />
      }
    </ModelsPage>
  );
}

export function ModelConnectionsSettings() {
  return (
    <ModelsPage
      title="API keys & sign-ins"
      description="Sign in to the services you already pay for, or add an API key. Their models become available to Pi."
    >
      {({ account, message }) => (
        <PiModelProviders agentAccountId={account.id} description={message} />
      )}
    </ModelsPage>
  );
}

function ModelsOverview({
  agentAccountId,
  settings,
}: {
  agentAccountId: string;
  settings: AgentAccountSettings | undefined;
}) {
  const providers = useEnvironmentStore((state) => state.accountProviders[agentAccountId]);
  const catalog = useEnvironmentStore((state) => state.accountModels[agentAccountId]?.models);
  const loadAccountProviders = useEnvironmentStore((state) => state.loadAccountProviders);

  useEffect(() => {
    loadAccountProviders(agentAccountId);
  }, [agentAccountId, loadAccountProviders]);

  const connected = providers?.providers?.providers.filter((provider) => provider.configured);
  const models = settings ? visibleModels(catalog, settings.models) : undefined;
  const shown = models?.filter((model) => model.enabled).length;
  const favorites = models?.filter((model) => model.favorite).length;

  return (
    <SettingsSection title="Overview">
      <ul aria-label="Models overview" className={settingsCard}>
        <li>
          <Link to="/settings/models/connections" className={settingsLinkRow}>
            <SettingsRow
              icon={<IconKey1 />}
              title="API keys & sign-ins"
              description={
                connected === undefined
                  ? "Checking your providers…"
                  : connected.length === 0
                    ? "No provider connected yet. Sign in or add an API key to use its models."
                    : `${plural(connected.length, "provider")} connected: ${connected
                        .map((provider) => provider.name)
                        .join(", ")}`
              }
            >
              <SettingsRowChevron />
            </SettingsRow>
          </Link>
        </li>
        <li>
          <Link to="/settings/models/available" className={settingsLinkRow}>
            <SettingsRow
              icon={<IconBrain />}
              title="Available models"
              description={
                models === undefined || (catalog === undefined && models.length === 0)
                  ? "Loading models…"
                  : `${shown} of ${plural(models.length, "model")} shown in the picker · ${plural(favorites ?? 0, "favorite")}`
              }
            >
              <SettingsRowChevron />
            </SettingsRow>
          </Link>
        </li>
      </ul>
    </SettingsSection>
  );
}
