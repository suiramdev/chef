import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Accordion } from "@chef/ui/components/accordion";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useRef, useState } from "react";

import { harnessName } from "../../../features/select-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { releaseNumber } from "../lib/tools";
import { AccountDefaultSettings } from "./AccountDefaultSettings";
import { AccountModelsSettings } from "./AccountModelsSettings";
import { PiModelProviders } from "./PiModelProviders";
import { ProviderAccount } from "./ProviderAccount";
import { SettingsPage, SettingsSection, settingsCard } from "./SettingsLayout";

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
  const checking = accounts.some(
    (account) => !accountStatuses[account.id] || accountStatuses[account.id]?.loading,
  );

  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ target: string; message: string } | null>(null);
  const [toggleError, setToggleError] = useState<{ target: string; message: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const renameInput = useRef<HTMLInputElement>(null);
  const accountSwitches = useRef(new Map<string, HTMLElement>());
  const renameButtons = useRef(new Map<string, HTMLButtonElement>());
  const restoreField = useRef<(() => void) | null>(null);

  const saveName = async (agentAccountId: string) => {
    if (pending) return;
    const value = rename.trim();

    if (!value || value.length > 64) {
      setError({
        target: agentAccountId,
        message: "Enter an account name between 1 and 64 characters.",
      });

      renameInput.current?.focus();

      return;
    }

    setError(null);
    setPending(agentAccountId);

    try {
      await desktop.request({ type: "rename-agent-account", agentAccountId, name: value });
      setEditing(null);
      setAnnouncement(`Renamed account to ${value}.`);
      restoreField.current = () => renameButtons.current.get(agentAccountId)?.focus();
    } catch (cause) {
      setError({ target: agentAccountId, message: userMessage(cause) });
      restoreField.current = () => renameInput.current?.focus();
    } finally {
      setPending(null);
    }
  };

  const setAccountEnabled = async (accountId: string, enabled: boolean) => {
    if (pending) return;
    setPending(accountId);
    setToggleError(null);

    try {
      await desktop.request({
        type: "set-agent-account-enabled",
        agentAccountId: accountId,
        enabled,
      });

      setAnnouncement(
        enabled ? "Account enabled for new Runs." : "Account disabled. Active Runs continue.",
      );
    } catch (cause) {
      setToggleError({ target: accountId, message: userMessage(cause) });
    } finally {
      restoreField.current = () => accountSwitches.current.get(accountId)?.focus();
      setPending(null);
    }
  };

  useEffect(() => {
    if (pending !== null || !restoreField.current) return;
    const restore = restoreField.current;
    restoreField.current = null;
    restore();
  });

  useEffect(() => {
    loadAccounts();
  }, [accounts, loadAccounts]);

  if (view.status !== "ready") return null;

  return (
    <SettingsPage
      title="Provider"
      description="Pi runs inside Chef on the model providers you add here."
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

            for (const account of accounts) {
              if (accountModels[account.id] !== undefined) refreshAccountModels(account.id);
              if (accountProviders[account.id] !== undefined) refreshAccountProviders(account.id);
            }
          }}
        >
          <IconArrowRotateClockwise aria-hidden="true" />
        </Button>
      }
    >
      <SettingsSection title="Pi">
        <div className={settingsCard}>
          <Accordion
            value={expanded ? [expanded] : []}
            disabled={pending !== null}
            onValueChange={(values: string[]) => {
              setExpanded(values[0] ?? null);
              setEditing(null);
              setError(null);
            }}
          >
            {accounts.map((account) => {
              const load = accountStatuses[account.id];
              const status = load?.status;
              const rowError = error?.target === account.id;
              const busy = pending === account.id;
              const open = expanded === account.id;
              const settings = view.snapshot.agentAccountSettings.find(
                (item) => item.agentAccountId === account.id,
              );

              return (
                <ProviderAccount
                  key={account.id}
                  account={account}
                  load={load}
                  open={open}
                  disabled={pending !== null}
                  toggleError={toggleError?.target === account.id ? toggleError.message : undefined}
                  onEnabledChange={(enabled) => void setAccountEnabled(account.id, enabled)}
                  switchRef={(node) => {
                    if (node) accountSwitches.current.set(account.id, node);
                    else accountSwitches.current.delete(account.id);
                  }}
                >
                  <div
                    className="space-y-4 border-t px-4 py-4"
                    aria-busy={busy || (load?.loading ?? true)}
                  >
                    {editing === account.id ? (
                      <form
                        className="space-y-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveName(account.id);
                        }}
                      >
                        <label
                          htmlFor={`account-name-${account.id}`}
                          className="block text-sm font-medium"
                        >
                          Account name for {account.name}
                        </label>
                        <Input
                          ref={renameInput}
                          autoFocus
                          id={`account-name-${account.id}`}
                          name="accountName"
                          autoComplete="off"
                          maxLength={64}
                          value={rename}
                          disabled={busy}
                          aria-invalid={rowError}
                          aria-describedby={rowError ? `account-error-${account.id}` : undefined}
                          onChange={(event) => setRename(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Escape" && !busy) {
                              setEditing(null);
                              setError(null);
                              restoreField.current = () =>
                                renameButtons.current.get(account.id)?.focus();
                            }
                          }}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button type="submit" disabled={pending !== null}>
                            {busy && <Spinner />}Save name
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              setEditing(null);
                              setError(null);
                              restoreField.current = () =>
                                renameButtons.current.get(account.id)?.focus();
                            }}
                          >
                            Cancel rename
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pending !== null}
                          ref={(node) => {
                            if (node) renameButtons.current.set(account.id, node);
                            else renameButtons.current.delete(account.id);
                          }}
                          aria-label={`Rename ${account.name}`}
                          onClick={() => {
                            setEditing(account.id);
                            setRename(account.name);
                            setError(null);
                          }}
                        >
                          Rename
                        </Button>
                      </div>
                    )}
                    {!load || load.loading ? (
                      <p role="status" className="text-sm">
                        <ThinkingShimmer>Checking connection…</ThinkingShimmer>
                      </p>
                    ) : load.error ? (
                      <p role="alert" className="text-sm">
                        {load.error} Refresh providers to try again.
                      </p>
                    ) : (
                      status && (
                        <>
                          {status.message && (
                            <p className="text-sm text-muted-foreground">{status.message}</p>
                          )}
                          {status.version && (
                            <p className="text-xs text-muted-foreground">
                              {releaseNumber(status.version)
                                ? `v${releaseNumber(status.version)}`
                                : status.version}
                            </p>
                          )}
                        </>
                      )
                    )}
                    {rowError && (
                      <p id={`account-error-${account.id}`} role="alert" className="text-sm">
                        {error.message}{" "}
                        {editing === account.id
                          ? "Edit the name and try again."
                          : "Refresh providers and try again."}
                      </p>
                    )}
                    <PiModelProviders agentAccountId={account.id} />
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
                  </div>
                </ProviderAccount>
              );
            })}
          </Accordion>
        </div>
      </SettingsSection>
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </SettingsPage>
  );
}
