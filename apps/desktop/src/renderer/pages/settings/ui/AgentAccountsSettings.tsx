import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

export function AgentAccountsSettings() {
  const { view } = useDesktopState();
  const { accountStatuses, loadAccounts, refreshAccounts } = useEnvironmentStore();
  const accounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const checking = accounts.some(
    (account) => !accountStatuses[account.id] || accountStatuses[account.id]?.loading,
  );

  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ target: string; message: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const createInput = useRef<HTMLInputElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const renameButtons = useRef(new Map<string, HTMLButtonElement>());
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const restoreField = useRef<(() => void) | null>(null);

  const saveName = async (agentAccountId?: string) => {
    if (pending) return;
    const target = agentAccountId ?? "create";
    const value = (agentAccountId ? rename : name).trim();
    const input = agentAccountId ? renameInput : createInput;

    if (!value || value.length > 64) {
      setError({ target, message: "Enter an account name between 1 and 64 characters." });
      input.current?.focus();

      return;
    }

    setError(null);
    setPending(target);

    try {
      if (agentAccountId) {
        await desktop.request({ type: "rename-agent-account", agentAccountId, name: value });
        setEditing(null);
        setAnnouncement(`Renamed account to ${value}.`);
        restoreField.current = () => renameButtons.current.get(agentAccountId)?.focus();
      } else {
        await desktop.createAgentAccount({
          type: "create-agent-account",
          harnessId: "claude",
          name: value,
        });

        setName("");
        setAnnouncement(`Created ${value}. Run its native login command, then refresh accounts.`);
        restoreField.current = () => createInput.current?.focus();
      }
    } catch (cause) {
      setError({ target, message: userMessage(cause) });
      restoreField.current = () => input.current?.focus();
    } finally {
      setPending(null);
    }
  };

  const removeAccount = async (agentAccountId: string) => {
    if (pending) return;
    setPending(agentAccountId);
    setError(null);

    try {
      await desktop.request({ type: "remove-agent-account", agentAccountId });
      setConfirmRemove(null);
      setAnnouncement("Account removed from Chef. Native profile files and sign-in were kept.");
      restoreField.current = () => createInput.current?.focus();
    } catch (cause) {
      setError({ target: agentAccountId, message: userMessage(cause) });
    } finally {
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
      title="Agent accounts"
      description="Manage native profiles. Default accounts use the CLI's existing settings and environment; additional Claude accounts use isolated native profiles. Chef does not store or copy credentials."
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
      <p role="status" className="text-sm text-muted-foreground">
        {announcement}
      </p>
      <SettingsSection
        title="Add Claude account"
        description="Create a named, isolated Claude Code profile, then sign in with its native login command. Additional profiles require a verified subscription to run."
      >
        <form
          className="space-y-3"
          aria-busy={pending === "create"}
          onSubmit={(event) => {
            event.preventDefault();
            void saveName();
          }}
        >
          <label htmlFor="new-agent-account-name" className="block text-sm font-medium">
            Account name
          </label>
          <Input
            id="new-agent-account-name"
            ref={createInput}
            name="accountName"
            autoComplete="off"
            maxLength={64}
            value={name}
            disabled={pending === "create"}
            aria-invalid={error?.target === "create"}
            aria-describedby={error?.target === "create" ? "new-agent-account-error" : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          {error?.target === "create" && (
            <p id="new-agent-account-error" role="alert" className="text-sm">
              {error.message} Edit the name and try again.
            </p>
          )}
          <Button type="submit" disabled={pending !== null}>
            {pending === "create" && <Spinner />}Create Claude account
          </Button>
        </form>
      </SettingsSection>
      {accounts.map((account) => {
        const load = accountStatuses[account.id];
        const status = load?.status;
        const harness = account.harnessId === "claude" ? "Claude Code" : "Codex";
        const isDefault = account.configDirectory === null;
        const inUse = view.snapshot.threads.some((thread) => thread.agentAccountId === account.id);
        const rowError = error?.target === account.id;
        const busy = pending === account.id;
        const removalReason = isDefault
          ? "The native default account cannot be removed."
          : inUse
            ? "This account cannot be removed because a saved Thread uses it."
            : "Removing this account from Chef keeps its native profile files and sign-in.";

        return (
          <div key={account.id} className="min-w-0 wrap-anywhere">
            <SettingsSection
              title={`${account.name} · ${harness}`}
              description={
                isDefault
                  ? "Native default profile. Existing Threads keep their account association."
                  : "Isolated native profile. Existing Threads keep their account association."
              }
            >
              <div className="mb-3 space-y-3 break-words" aria-busy={busy}>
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
                      disabled={pending !== null}
                      ref={(node) => {
                        if (node) renameButtons.current.set(account.id, node);
                        else renameButtons.current.delete(account.id);
                      }}
                      aria-label={`Rename ${account.name}`}
                      onClick={() => {
                        setEditing(account.id);
                        setRename(account.name);
                        setConfirmRemove(null);
                        setError(null);
                      }}
                    >
                      Rename
                    </Button>
                    {!isDefault && (
                      <Button
                        type="button"
                        variant="outline"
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
                <p id={`account-removal-${account.id}`} className="text-sm text-muted-foreground">
                  {removalReason}
                </p>
                {confirmRemove === account.id && !isDefault && (
                  <div className="space-y-3">
                    <p className="text-sm">
                      Remove {account.name} from Chef? Native profile files and sign-in will be
                      kept.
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
                      : "Refresh accounts and try again."}
                  </p>
                )}
              </div>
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
                        {!isDefault && (
                          <SettingsRow
                            title={
                              status.authentication === "ready" &&
                              status.authKind === "subscription"
                                ? "Subscription ready"
                                : "Not subscription-ready"
                            }
                            description={
                              status.authentication === "ready" &&
                              status.authKind === "subscription"
                                ? "This isolated profile can run with its verified native subscription."
                                : "Additional Claude profiles require verified subscription authentication. API billing, other authentication and unverified billing cannot run here. Sign in with the command below, then refresh accounts."
                            }
                          />
                        )}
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
          </div>
        );
      })}
      <Button variant="outline" render={<Link to="/settings/tools" />}>
        Open Tools settings
      </Button>
    </SettingsPage>
  );
}
