import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import { useEffect } from "react";

import { harnessName } from "../../../features/select-model";
import { useDesktopState } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { releaseNumber } from "../lib/tools";
import { AccountDefaultSettings } from "./AccountDefaultSettings";
import { AccountModelsSettings } from "./AccountModelsSettings";
import { PiModelProviders } from "./PiModelProviders";
import { SettingsPage } from "./SettingsLayout";

export function AgentAccountsSettings() {
  const { view } = useDesktopState();
  const {
    accountStatuses,
    loadAccounts,
    refreshAccounts,
    accountModels,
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

  if (view.status !== "ready") return null;

  const settings = account
    ? view.snapshot.agentAccountSettings.find((item) => item.agentAccountId === account.id)
    : undefined;

  const version = load?.status?.version;
  const release = version ? releaseNumber(version) : null;

  return (
    <SettingsPage
      title="Provider"
      description={
        <>
          Pi runs inside Chef on the model providers you add here.
          {version && ` Pi ${release ? `v${release}` : version}.`}
        </>
      }
      actions={
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Refresh providers"
          title="Refresh providers"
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
            {load.error} Refresh providers to try again.
          </p>
        )
      )}
      {account && (
        <>
          <PiModelProviders
            agentAccountId={account.id}
            description={load?.status?.message ?? undefined}
          />
          {settings && (
            <>
              <AccountDefaultSettings
                account={account}
                harness={harnessName(account.harnessId)}
                settings={settings}
              />
              <AccountModelsSettings agentAccountId={account.id} settings={settings} />
            </>
          )}
        </>
      )}
    </SettingsPage>
  );
}
