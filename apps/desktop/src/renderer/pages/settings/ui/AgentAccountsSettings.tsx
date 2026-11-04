import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import type { AgentHarnessId } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Accordion } from "@chef/ui/components/accordion";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { formatLaunchArguments } from "../../../entities/agent-model";
import { harnessName } from "../../../features/select-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { releaseNumber } from "../lib/tools";
import { AccountDefaultSettings } from "./AccountDefaultSettings";
import { AccountModelsSettings } from "./AccountModelsSettings";
import { AccountRuntimeSettings } from "./AccountRuntimeSettings";
import { AddProviderDialog } from "./AddProviderDialog";
import { CustomAcpAgentForm, type CustomAcpAgentValues } from "./CustomAcpAgentForm";
import { HarnessVersion } from "./HarnessVersion";
import { ProviderAccount } from "./ProviderAccount";
import { ProviderSignIn } from "./ProviderSignIn";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

const providerSections = [
  { harnessId: "claude", title: "Claude Code", always: true },
  { harnessId: "codex", title: "Codex", always: true },
  { harnessId: "pi", title: "Pi", always: false },
  { harnessId: "omp", title: "OMP", always: false },
  { harnessId: "opencode", title: "OpenCode", always: false },
  { harnessId: "opencode-acp", title: "OpenCode (ACP)", always: false },
  { harnessId: "custom-acp", title: "Custom ACP agents", always: false },
] as const;

const sectionHints: Partial<Record<AgentHarnessId, string>> = {
  pi: "Pi signs in to its own providers. Configure them by running pi in a terminal, then /login, and refresh providers.",
};

export function AgentAccountsSettings({ addProvider = false }: { addProvider?: boolean }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const {
    accountStatuses,
    loadAccounts,
    refreshAccounts,
    toolsLoading,
    loadTools,
    refreshTools,
    accountModels,
    refreshAccountModels,
  } = useEnvironmentStore();

  const accounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const checking =
    toolsLoading ||
    accounts.some(
      (account) => !accountStatuses[account.id] || accountStatuses[account.id]?.loading,
    );

  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editingAgent, setEditingAgent] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ target: string; message: string } | null>(null);
  const [toggleError, setToggleError] = useState<{ target: string; message: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [adding, setAdding] = useState(false);
  const renameInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const accountSwitches = useRef(new Map<string, HTMLElement>());
  const renameButtons = useRef(new Map<string, HTMLButtonElement>());
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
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

  const saveAgent = async (agentAccountId: string, values: CustomAcpAgentValues) => {
    await desktop.request({ type: "update-custom-acp-agent", agentAccountId, ...values });
    setEditingAgent(null);
    setAnnouncement(`Saved ${values.name}.`);
    restoreField.current = () => renameButtons.current.get(agentAccountId)?.focus();
  };

  const removeAccount = async (agentAccountId: string) => {
    if (pending) return;
    setPending(agentAccountId);
    setError(null);

    try {
      await desktop.request({ type: "remove-agent-account", agentAccountId });
      setConfirmRemove(null);
      setAnnouncement("Account removed from Chef. Native profile files and sign-in were kept.");
      setExpanded(null);
      restoreField.current = () => addButton.current?.focus();
    } catch (cause) {
      setError({ target: agentAccountId, message: userMessage(cause) });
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
    if (!addProvider) return;
    setAdding(true);
    void navigate({ to: "/settings/accounts", search: {}, replace: true });
  }, [addProvider, navigate]);

  useEffect(() => {
    loadAccounts();
  }, [accounts, loadAccounts]);

  useEffect(() => {
    loadTools();
  }, [loadTools]);

  if (view.status !== "ready") return null;

  return (
    <SettingsPage
      title="Provider"
      description="Connect your coding tools. Chef uses their native sign-in."
      actions={
        <>
          <AddProviderDialog
            open={adding}
            onOpenChange={setAdding}
            disabled={pending !== null}
            triggerRef={addButton}
            onAdded={(id, name) => {
              setExpanded(id);
              setAnnouncement(`Added ${name}.`);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Refresh providers"
            title="Refresh providers"
            disabled={checking}
            onClick={() => {
              refreshAccounts();
              refreshTools();

              for (const account of accounts)
                if (accountModels[account.id] !== undefined) refreshAccountModels(account.id);
            }}
          >
            <IconArrowRotateClockwise aria-hidden="true" />
          </Button>
        </>
      }
    >
      {providerSections
        .filter(
          ({ harnessId, always }) =>
            always || accounts.some((account) => account.harnessId === harnessId),
        )
        .map(({ harnessId, title }) => (
          <SettingsSection
            key={harnessId}
            title={title}
            description={sectionHints[harnessId]}
            action={
              <div className="shrink-0 self-start">
                <HarnessVersion harness={harnessId} title={title} />
              </div>
            }
          >
            <div className={settingsCard}>
              <Accordion
                value={expanded ? [expanded] : []}
                disabled={pending !== null}
                onValueChange={(values: string[]) => {
                  setExpanded(values[0] ?? null);
                  setEditing(null);
                  setEditingAgent(null);
                  setConfirmRemove(null);
                  setError(null);
                }}
              >
                {accounts
                  .filter((account) => account.harnessId === harnessId)
                  .map((account) => {
                    const load = accountStatuses[account.id];
                    const status = load?.status;
                    const isDefault = account.configDirectory === null;
                    const { customAgent } = account;
                    const removable = !isDefault || customAgent !== undefined;
                    const inUse = view.snapshot.missions.some(
                      (mission) => mission.agentAccountId === account.id,
                    );

                    const rowError = error?.target === account.id;
                    const busy = pending === account.id;
                    const open = expanded === account.id;
                    const settings = view.snapshot.agentAccountSettings.find(
                      (item) => item.agentAccountId === account.id,
                    );

                    const subscriptionReady =
                      status?.authentication === "ready" && status.authKind === "subscription";

                    const removalReason = inUse
                      ? "A saved Mission uses this account. It cannot be removed."
                      : customAgent
                        ? "Removing this agent deletes its command and environment from Chef."
                        : "Removing this account keeps its native files and sign-in.";

                    return (
                      <ProviderAccount
                        key={account.id}
                        account={account}
                        load={load}
                        open={open}
                        disabled={pending !== null}
                        toggleError={
                          toggleError?.target === account.id ? toggleError.message : undefined
                        }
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
                          {customAgent && editingAgent === account.id ? (
                            <CustomAcpAgentForm
                              initial={{ name: account.name, customAgent }}
                              submitLabel="Save agent"
                              onSubmit={(values) => saveAgent(account.id, values)}
                              footer={(submit) => (
                                <div className="flex flex-wrap gap-2">
                                  {submit}
                                  <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                      setEditingAgent(null);
                                      restoreField.current = () =>
                                        renameButtons.current.get(account.id)?.focus();
                                    }}
                                  >
                                    Cancel editing
                                  </Button>
                                </div>
                              )}
                            />
                          ) : editing === account.id ? (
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
                                aria-describedby={
                                  rowError ? `account-error-${account.id}` : undefined
                                }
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
                                aria-label={`${customAgent ? "Edit" : "Rename"} ${account.name}`}
                                onClick={() => {
                                  if (customAgent) setEditingAgent(account.id);
                                  else {
                                    setEditing(account.id);
                                    setRename(account.name);
                                  }

                                  setConfirmRemove(null);
                                  setError(null);
                                }}
                              >
                                {customAgent ? "Edit" : "Rename"}
                              </Button>
                              {removable && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  ref={(node) => {
                                    if (node) removeButtons.current.set(account.id, node);
                                    else removeButtons.current.delete(account.id);
                                  }}
                                  disabled={inUse || pending !== null}
                                  aria-label={`Remove ${account.name}`}
                                  aria-describedby={`account-removal-${account.id}`}
                                  onClick={() => {
                                    setConfirmRemove(account.id);
                                    setEditing(null);
                                    setError(null);
                                  }}
                                >
                                  Remove
                                </Button>
                              )}
                            </div>
                          )}
                          {customAgent && editingAgent !== account.id && (
                            <div className="space-y-1 text-sm">
                              <p className="wrap-anywhere">
                                <span className="text-muted-foreground">Command: </span>
                                <code className="font-mono text-xs">
                                  {[customAgent.command, formatLaunchArguments(customAgent.args)]
                                    .filter(Boolean)
                                    .join(" ")}
                                </code>
                              </p>
                              <p className="wrap-anywhere">
                                <span className="text-muted-foreground">Environment: </span>
                                {customAgent.envKeys.length > 0
                                  ? `${customAgent.envKeys.join(", ")} (values hidden)`
                                  : "None"}
                              </p>
                            </div>
                          )}
                          {removable && (
                            <p
                              id={`account-removal-${account.id}`}
                              className="text-xs text-muted-foreground"
                            >
                              {removalReason}
                            </p>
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
                                {status.message &&
                                  !(
                                    account.harnessId === "claude" &&
                                    status.available &&
                                    status.authentication === "required"
                                  ) && (
                                    <p className="text-sm text-muted-foreground">
                                      {status.message}
                                    </p>
                                  )}
                                {!isDefault &&
                                  status.available &&
                                  status.authentication === "ready" &&
                                  !subscriptionReady && (
                                    <p className="text-sm">
                                      This profile needs a verified Claude subscription. API billing
                                      cannot be used for additional profiles.
                                    </p>
                                  )}
                                {account.harnessId === "claude" &&
                                  status.available &&
                                  !(
                                    status.authentication === "ready" &&
                                    (isDefault || status.authKind === "subscription")
                                  ) && (
                                    <ProviderSignIn
                                      target={{ kind: "account", accountId: account.id }}
                                      accountName={account.name}
                                    />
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
                          {confirmRemove === account.id && (
                            <div className="space-y-3">
                              <p className="text-sm">
                                {customAgent
                                  ? `Remove ${account.name} from Chef? Its command and environment will be deleted.`
                                  : `Remove ${account.name} from Chef? Native profile files and sign-in will be kept.`}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  autoFocus
                                  type="button"
                                  variant="destructive"
                                  disabled={inUse || pending !== null}
                                  onClick={() => void removeAccount(account.id)}
                                >
                                  {busy && <Spinner />}Confirm removal
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() => {
                                    setConfirmRemove(null);
                                    setError(null);
                                    restoreField.current = () =>
                                      removeButtons.current.get(account.id)?.focus();
                                  }}
                                >
                                  Cancel removal
                                </Button>
                              </div>
                            </div>
                          )}
                          {rowError && (
                            <p id={`account-error-${account.id}`} role="alert" className="text-sm">
                              {error.message}{" "}
                              {editing === account.id
                                ? "Edit the name and try again."
                                : "Refresh providers and try again."}
                            </p>
                          )}
                          {settings && (
                            <>
                              {account.harnessId === "claude" && (
                                <AccountRuntimeSettings
                                  agentAccountId={account.id}
                                  settings={settings}
                                />
                              )}
                              <AccountDefaultSettings
                                account={account}
                                harness={harnessName(account)}
                                settings={settings}
                              />
                              <AccountModelsSettings
                                agentAccountId={account.id}
                                settings={settings}
                              />
                            </>
                          )}
                        </div>
                      </ProviderAccount>
                    );
                  })}
              </Accordion>
              {!accounts.some((account) => account.harnessId === harnessId) && (
                <SettingsRow
                  title="No profiles"
                  description="No native profile is registered for this provider."
                />
              )}
            </div>
          </SettingsSection>
        ))}
      <p className="text-xs text-muted-foreground">
        Chef never copies provider sign-in. Custom agent environment values stay in Chef's local
        data.
        <span role="status" className="sr-only">
          {announcement}
        </span>
      </p>
    </SettingsPage>
  );
}
