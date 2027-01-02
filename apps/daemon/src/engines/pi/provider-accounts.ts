import { AsyncLocalStorage } from "node:async_hooks";

import type {
  Database,
  ProviderAccountState,
  StoredProviderAccount,
  StoredProviderSecret,
} from "@chef/database";
import { currentWindows, type ProviderUsage, type ProviderUsageWindow } from "@chef/domain";
import { log } from "evlog";

export type ProviderAccountDatabase = Pick<
  Database,
  | "agentAccountSettings"
  | "providerAccounts"
  | "providerSecret"
  | "saveProviderSecret"
  | "saveProviderAccountState"
  | "providerUsage"
  | "saveProviderUsage"
  | "deleteProviderAccount"
>;

export type { StoredProviderAccount, StoredProviderSecret };

export interface ProviderAccountTarget {
  readonly providerId: string;
  readonly accountId: string;
  readonly name?: string;
}

const selected = new AsyncLocalStorage<ProviderAccountTarget>();

export const withProviderAccount = <A>(target: ProviderAccountTarget, run: () => A): A =>
  selected.run(target, run);

export const selectedAccount = (providerId: string): ProviderAccountTarget | undefined => {
  const target = selected.getStore();

  return target?.providerId === providerId ? target : undefined;
};

const unknownResetRetryMs = 30 * 60_000;

function withReported(
  known: ReadonlyArray<ProviderUsageWindow>,
  reported: ReadonlyArray<ProviderUsageWindow>,
): ProviderUsage {
  const readAt = Date.now();
  const kept = currentWindows(known, readAt).filter(
    ({ label }) => !reported.some((window) => window.label === label),
  );

  return {
    windows: [...reported, ...kept].toSorted((a, b) => a.label.localeCompare(b.label)),
    readAt,
  };
}

export class ProviderAccounts {
  private readonly retryAt = new Map<string, number>();
  private changed = Promise.withResolvers<void>();

  constructor(
    private readonly database: ProviderAccountDatabase,
    readonly agentAccountId: string,
  ) {}

  all(): Promise<ReadonlyArray<StoredProviderAccount>> {
    return this.database.providerAccounts(this.agentAccountId);
  }

  async of(providerId: string): Promise<ReadonlyArray<StoredProviderAccount>> {
    return (await this.all()).filter((account) => account.providerId === providerId);
  }

  async fallbacks() {
    return (await this.database.agentAccountSettings(this.agentAccountId)).fallbacks;
  }

  limited(account: StoredProviderAccount, now = Date.now()): boolean {
    return account.limited && now < (account.limitedUntil ?? this.retryAt.get(account.id) ?? 0);
  }

  preferred(accounts: ReadonlyArray<StoredProviderAccount>): StoredProviderAccount | undefined {
    const active = accounts.filter((account) => !account.paused);
    const signedIn = active.filter((account) => !account.signedOut);

    return signedIn.find((account) => !this.limited(account)) ?? signedIn[0] ?? active[0];
  }

  async limit(account: StoredProviderAccount, until: number | null): Promise<void> {
    if (until === null) this.retryAt.set(account.id, Date.now() + unknownResetRetryMs);
    await this.save(account, { limited: true, limitedUntil: until });
    log.info({
      action: "provider_account_limited",
      accountId: account.id,
      providerId: account.providerId,
      until,
    });
  }

  async signOut(account: Pick<StoredProviderAccount, "id" | "providerId">): Promise<void> {
    await this.save(account, { signedOut: true });
    log.info({
      action: "provider_account_signed_out",
      accountId: account.id,
      providerId: account.providerId,
    });
  }

  async working(account: StoredProviderAccount): Promise<void> {
    if (account.limited || account.signedOut)
      await this.save(account, { limited: false, limitedUntil: null, signedOut: false });
  }

  async measured(
    account: StoredProviderAccount,
    windows: ReadonlyArray<ProviderUsageWindow>,
  ): Promise<void> {
    if (windows.length === 0) return;

    const stored = (await this.of(account.providerId)).find(({ id }) => id === account.id);

    await this.save(account, { usage: withReported(stored?.usage?.windows ?? [], windows) });
  }

  usageWithoutAccount(): Promise<ReadonlyMap<string, ProviderUsage>> {
    return this.database.providerUsage(this.agentAccountId);
  }

  async measuredWithoutAccount(
    providerId: string,
    windows: ReadonlyArray<ProviderUsageWindow>,
  ): Promise<void> {
    if (windows.length === 0) return;

    const known = (await this.usageWithoutAccount()).get(providerId)?.windows ?? [];

    await this.database.saveProviderUsage(
      this.agentAccountId,
      providerId,
      withReported(known, windows),
    );
  }

  async save(account: Pick<StoredProviderAccount, "id">, state: ProviderAccountState) {
    await this.database.saveProviderAccountState(account.id, state);

    if (state.limited === false || state.signedOut === false) this.touch();
  }

  touch(): void {
    this.changed.resolve();
    this.changed = Promise.withResolvers<void>();
  }

  nextChange(): Promise<void> {
    return this.changed.promise;
  }
}
