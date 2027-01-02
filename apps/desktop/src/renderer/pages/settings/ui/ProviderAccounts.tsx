import { clockTime, describeAccount } from "@chef/client-runtime/model-accounts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import {
  type AgentAccountProvider,
  limitStatus,
  type ProviderAccount,
  type ProviderUsage,
} from "@chef/domain";
import { SortableList } from "@chef/ui/components/sortable-list";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { RenameDialog } from "../../../shared/ui/rename-dialog";
import {
  AccountRowView,
  ProviderAccountsView,
  ProviderGroup,
  RemoveAccountDialog,
} from "./ProviderAccountsView";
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
    <ProviderAccountsView
      updated={
        readAt > 0
          ? now - readAt < 60_000
            ? "Updated just now"
            : `Updated ${formatCompactRelativeTime(new Date(readAt).toISOString(), now)} ago`
          : null
      }
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      dialogs={
        <>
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
          <RemoveAccountDialog
            open={dialog?.kind === "remove"}
            name={dialog?.account.name}
            apiKey={dialog?.account.method === "api_key"}
            pending={removing}
            onClose={() => setDialog(undefined)}
            onRemove={() => dialog && void remove(dialog)}
          />
        </>
      }
    >
      {providers.map((provider) => {
        const accounts = provider.accounts ?? [];

        return (
          <ProviderGroup
            key={provider.id}
            providerId={provider.id}
            name={provider.name}
            accounts={accounts.length}
            source={provider.source ?? "Configured"}
            usage={
              provider.usage && provider.usage.windows.length > 0 ? (
                <UsageMeters usage={provider.usage} now={now} />
              ) : undefined
            }
            onAdd={provider.oauth || provider.apiKey ? () => onAdd(provider.id) : undefined}
          >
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
                    onRename={() => setDialog({ kind: "rename", account, providerId: provider.id })}
                    onPause={() =>
                      void attempt(update(account.id, { paused: account.state !== "paused" }))
                    }
                    onRemove={() => setDialog({ kind: "remove", account, providerId: provider.id })}
                  />
                ) : null;
              }}
            </SortableList>
          </ProviderGroup>
        );
      })}
    </ProviderAccountsView>
  );
}

function accountStatus(account: ProviderAccount, now: number): string | null {
  switch (account.state) {
    case "ready":
      return null;
    case "paused":
      return "Paused";
    case "signed-out":
      return account.method === "api_key" ? "Key rejected" : "Signed out";
    case "used-up":
      return account.usedUpUntil === null
        ? "Used up"
        : `Used up until ${clockTime(account.usedUpUntil, now)}`;
  }
}

function UsageMeters({ usage, now }: { usage: ProviderUsage; now: number }) {
  return usage.windows.map((window) => (
    <UsageMeter
      key={window.label}
      label={window.label}
      usedPercent={window.usedPercent}
      status={limitStatus(window)}
      resetsAt={window.resetsAt}
      now={now}
    />
  ));
}

function AccountUsage({ account, now }: { account: ProviderAccount; now: number }) {
  if (account.usage && account.usage.windows.length > 0)
    return <UsageMeters usage={account.usage} now={now} />;

  return account.billed ? "Billed per use, no quota" : "No usage reported";
}

function AccountRow({
  account,
  now,
  ...row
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
  return (
    <AccountRowView
      name={account.name}
      detail={describeAccount(account)}
      status={accountStatus(account, now)}
      paused={account.state === "paused"}
      signedOut={account.state === "signed-out"}
      apiKey={account.method === "api_key"}
      usage={<AccountUsage account={account} now={now} />}
      {...row}
    />
  );
}
