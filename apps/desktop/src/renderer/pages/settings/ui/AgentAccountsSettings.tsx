import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";

import { useDesktopState } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

export function AgentAccountsSettings() {
  const { view } = useDesktopState();
  const { accountStatuses, loadAccounts, refreshAccounts } = useEnvironmentStore();
  const accounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const checking = accounts.some(
    (account) => !accountStatuses[account.id] || accountStatuses[account.id]?.loading,
  );

  useEffect(() => {
    loadAccounts();
  }, [accounts, loadAccounts]);

  if (view.status !== "ready") return null;

  return (
    <SettingsPage
      title="Agent accounts"
      description="Native default profiles use the CLI's existing settings and environment. Chef does not store or copy credentials."
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={checking}
          onClick={refreshAccounts}
        >
          Refresh accounts
        </Button>
      }
    >
      {accounts.map((account) => {
        const load = accountStatuses[account.id];
        const status = load?.status;
        const harness = account.harnessId === "claude" ? "Claude Code" : "Codex";

        return (
          <SettingsSection
            key={account.id}
            title={`${account.name} · ${harness}`}
            description="Native default profile. Existing Threads keep their account association."
          >
            <div className={settingsCard} aria-busy={load?.loading ?? true}>
              {!load || load.loading ? (
                <div role="status">
                  <SettingsRow icon={<Spinner />} title="Checking account…" />
                </div>
              ) : load.error ? (
                <div role="alert">
                  <SettingsRow title="Account status unavailable" description={load.error} />
                </div>
              ) : status ? (
                <>
                  <SettingsRow
                    title={status.available ? "Available" : "Unavailable"}
                    description={status.message ?? status.version ?? undefined}
                  />
                  {status.available && (
                    <>
                      <SettingsRow
                        title="Authentication"
                        description={
                          status.authentication === "ready"
                            ? "Native authentication verified."
                            : status.authentication === "required"
                              ? "Native authentication required."
                              : "Native authentication unverified."
                        }
                      />
                      <SettingsRow
                        title="Billing"
                        description={
                          status.authKind === "subscription"
                            ? "Native subscription."
                            : status.authKind === "api-key"
                              ? "API billing applies."
                              : "Billing unverified."
                        }
                      />
                    </>
                  )}
                  {status.identity && (
                    <SettingsRow title="Identity" description={status.identity} />
                  )}
                  {status.loginCommand && (
                    <SettingsRow
                      title="Native login command"
                      description={
                        <div className="mt-2 space-y-2">
                          <Input
                            aria-label={`Login command for ${account.name}`}
                            readOnly
                            value={status.loginCommand}
                            onFocus={(event) => event.currentTarget.select()}
                          />
                          <p>
                            Run this command in your terminal, then refresh accounts. It preserves
                            this native profile's configuration selectors without changing Chef's
                            environment.
                          </p>
                        </div>
                      }
                    />
                  )}
                </>
              ) : null}
            </div>
          </SettingsSection>
        );
      })}
      <Button variant="outline" render={<Link to="/settings/tools" />}>
        Open Tools settings
      </Button>
    </SettingsPage>
  );
}
