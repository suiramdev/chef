import type { AgentAccountProvider, ProviderAccount } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { SortableList } from "@chef/ui/components/sortable-list";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconMore } from "@pixilui/icons/react/more";
import { IconPause } from "@pixilui/icons/react/pause";
import { IconPlay } from "@pixilui/icons/react/play";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { plural } from "../../../shared/lib/plural";
import {
  clockTime,
  formatCompactRelativeTime,
  useMinuteClock,
} from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { ProviderMark } from "../../../shared/ui/provider-logo";
import { RenameDialog } from "../../../shared/ui/rename-dialog";
import { describeAccount } from "../model/model-accounts";
import { SettingsCard, SettingsSection } from "./SettingsLayout";
import { UsageMeter } from "./UsageMeter";

type AccountDialog = { kind: "rename" | "remove"; account: ProviderAccount; providerId: string };

export function ProviderAccounts({
  agentAccountId,
  providers,
  inUse,
  onAdd,
  onSignIn,
}: {
  agentAccountId: string;
  providers: ReadonlyArray<AgentAccountProvider>;
  inUse: string | undefined;
  onAdd(providerId: string): void;
  onSignIn(provider: AgentAccountProvider, account: ProviderAccount): void;
}) {
  const changeProviders = useEnvironmentStore((state) => state.changeProviders);
  const now = useMinuteClock();
  const [dialog, setDialog] = useState<AccountDialog>();
  const [refreshing, setRefreshing] = useState(false);
  const [removing, setRemoving] = useState(false);

  const readAt = Math.max(
    0,
    ...providers.flatMap(({ accounts, usage }) =>
      [usage, ...(accounts ?? []).map((account) => account.usage)].map((read) => read?.readAt ?? 0),
    ),
  );

  const attempt = (change: Promise<void>) =>
    change.catch((cause: unknown) => {
      toast.error(userMessage(cause));
    });

  const update = (accountId: string, change: { name?: string; paused?: boolean }) =>
    changeProviders({ type: "update-provider-account", agentAccountId, accountId, ...change });

  const order = (providerId: string, accountIds: ReadonlyArray<string>) =>
    attempt(
      changeProviders({ type: "order-provider-accounts", agentAccountId, providerId, accountIds }),
    );

  const refresh = async () => {
    setRefreshing(true);
    await attempt(changeProviders({ type: "refresh-provider-usage", agentAccountId }));
    setRefreshing(false);
  };

  const remove = async ({ account, providerId }: AccountDialog) => {
    setRemoving(true);
    await attempt(
      changeProviders({
        type: "sign-out-agent-account-provider",
        agentAccountId,
        providerId,
        accountId: account.id,
      }),
    );

    setRemoving(false);
    setDialog(undefined);
  };

  return (
    <SettingsSection
      title="Accounts"
      description="Used from top to bottom. Chef returns to the first one when its quota resets."
      action={
        <div className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          {readAt > 0 && (
            <span>
              {now - readAt < 60_000
                ? "Updated just now"
                : `Updated ${formatCompactRelativeTime(new Date(readAt).toISOString(), now)} ago`}
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Refresh usage"
            aria-busy={refreshing}
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <IconRegenerate aria-hidden="true" />
          </Button>
        </div>
      }
    >
      <SettingsCard>
        {providers.map((provider) => {
          const accounts = provider.accounts ?? [];

          return (
            <section key={provider.id} aria-label={provider.name} className="divide-y">
              <header className="flex h-10 items-center gap-2 bg-muted/40 ps-3 pe-3">
                <ProviderMark providerId={provider.id} name={provider.name} />
                <h3 className="text-xs font-medium">{provider.name}</h3>
                <span className="flex-1 text-xs text-muted-foreground">
                  {accounts.length > 0 ? plural(accounts.length, "account") : "Set outside Chef"}
                </span>
                {(provider.oauth || provider.apiKey) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Add another ${provider.name} account`}
                    onClick={() => onAdd(provider.id)}
                  >
                    <IconAdd aria-hidden="true" />
                  </Button>
                )}
              </header>
              {accounts.length === 0 ? (
                <div className="flex flex-col gap-3 px-4 py-3">
                  <p className="text-xs text-muted-foreground">
                    {provider.source ?? "Configured"}.
                    {(provider.oauth || provider.apiKey) &&
                      " An account you add here is used instead."}
                  </p>
                  {provider.usage && provider.usage.windows.length > 0 && (
                    <div className="flex flex-wrap gap-x-5 gap-y-2">
                      {provider.usage.windows.map((window) => (
                        <UsageMeter key={window.label} window={window} now={now} />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <SortableList
                  aria-label={`${provider.name} accounts`}
                  ids={accounts.map(({ id }) => id)}
                  itemLabel={(id) => accounts.find((account) => account.id === id)?.name ?? id}
                  onReorder={(ids) => order(provider.id, ids)}
                >
                  {(id, handle, index) => {
                    const account = accounts.find((item) => item.id === id);

                    return account ? (
                      <AccountRow
                        handle={handle}
                        position={index + 1}
                        account={account}
                        inUse={account.id === inUse}
                        now={now}
                        onSignIn={() => onSignIn(provider, account)}
                        onUseFirst={
                          accounts[0]?.id === id
                            ? undefined
                            : () =>
                                void order(provider.id, [
                                  id,
                                  ...accounts.map((item) => item.id).filter((item) => item !== id),
                                ])
                        }
                        onRename={() =>
                          setDialog({ kind: "rename", account, providerId: provider.id })
                        }
                        onPause={() =>
                          void attempt(update(account.id, { paused: account.state !== "paused" }))
                        }
                        onRemove={() =>
                          setDialog({ kind: "remove", account, providerId: provider.id })
                        }
                      />
                    ) : null;
                  }}
                </SortableList>
              )}
            </section>
          );
        })}
      </SettingsCard>
      {dialog && (
        <RenameDialog
          subject="account"
          name={dialog.account.name}
          maxLength={64}
          open={dialog.kind === "rename"}
          onOpenChange={(open) => !open && setDialog(undefined)}
          onRename={(name) => update(dialog.account.id, { name })}
        />
      )}
      <AlertDialog
        open={dialog?.kind === "remove"}
        onOpenChange={(open) => !open && !removing && setDialog(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {dialog?.account.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Chef forgets its {dialog?.account.method === "api_key" ? "API key" : "sign-in"} and
              stops using it. The account itself isn't affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={removing}
              onClick={() => dialog && void remove(dialog)}
            >
              {removing && <Spinner data-icon="inline-start" aria-hidden />}
              Remove account
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}

function AccountRow({
  handle,
  position,
  account,
  inUse,
  now,
  onSignIn,
  onUseFirst,
  onRename,
  onPause,
  onRemove,
}: {
  handle: ReactNode;
  position: number;
  account: ProviderAccount;
  inUse: boolean;
  now: number;
  onSignIn(): void;
  onUseFirst: (() => void) | undefined;
  onRename(): void;
  onPause(): void;
  onRemove(): void;
}) {
  const paused = account.state === "paused";
  const signedOut = account.state === "signed-out";

  return (
    <div className="@container">
      <div className="flex min-h-15 flex-wrap items-center gap-x-2.5 gap-y-2 py-2.5 ps-2 pe-3">
        {handle}
        <span className="w-3 shrink-0 text-center text-xs text-muted-foreground tabular-nums">
          {position}
        </span>
        <div className={`min-w-0 flex-1 ${paused ? "opacity-60" : ""}`}>
          <div className="flex items-center gap-2 text-sm font-medium">
            <span className="truncate">{account.name}</span>
            {inUse ? (
              <Badge variant="solid" color="accent">
                In use
              </Badge>
            ) : (
              account.state !== "ready" && (
                <Badge variant="secondary">
                  {paused
                    ? "Paused"
                    : signedOut
                      ? account.method === "api_key"
                        ? "Key rejected"
                        : "Signed out"
                      : account.usedUpUntil === null
                        ? "Used up"
                        : `Used up until ${clockTime(account.usedUpUntil, now)}`}
                </Badge>
              )
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {describeAccount(account)}
          </p>
        </div>
        <div className="order-last flex w-full flex-wrap items-center gap-x-5 gap-y-2 ps-11 text-xs text-muted-foreground @xl:order-none @xl:w-67 @xl:ps-0">
          {signedOut ? (
            <Button type="button" variant="outline" size="sm" onClick={onSignIn}>
              {account.method === "api_key" ? "Enter a new key" : "Sign in again"}
            </Button>
          ) : paused ? (
            "Not used until you resume it."
          ) : account.usage && account.usage.windows.length > 0 ? (
            account.usage.windows.map((window) => (
              <UsageMeter key={window.label} window={window} now={now} />
            ))
          ) : account.billed ? (
            "Billed per use, no quota"
          ) : (
            "No usage reported"
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`More actions for ${account.name}`}
              />
            }
          >
            <IconMore aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onUseFirst && (
              <DropdownMenuItem onClick={onUseFirst}>
                <IconArrowUp aria-hidden="true" />
                Use first
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={onRename}>
              <IconEdit aria-hidden="true" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onPause}>
              {paused ? <IconPlay aria-hidden="true" /> : <IconPause aria-hidden="true" />}
              {paused ? "Resume" : "Pause"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onRemove}>
              <IconDelete aria-hidden="true" />
              Remove account
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
