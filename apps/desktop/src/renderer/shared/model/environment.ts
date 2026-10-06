import type { AgentAccountStatus, ForgeProvider, ForgeStatus, LocalTool } from "@chef/domain";
import { create } from "zustand";

import { desktop, userMessage } from "../api";

/** A forge CLI's report, or why it couldn't be asked. */
export type ForgeStatusLoad = ForgeStatus | { cli: "failed"; message: string };

export interface AgentAccountStatusLoad {
  status?: AgentAccountStatus;
  loading: boolean;
  error?: string;
}

export const forgeProviders = ["github", "gitlab", "gitea", "forgejo"] as const;

/** A probe older than this is read again, silently, the next time a screen mounts. */
const freshFor = 60_000;

type EnvironmentState = {
  /** Undefined until the first successful probe. */
  tools: ReadonlyArray<LocalTool> | undefined;
  toolsLoading: boolean;
  toolsError: string | undefined;
  accountStatuses: Partial<Record<string, AgentAccountStatusLoad>>;
  syncAccounts(ids: readonly string[]): void;
  loadAccounts(): void;
  refreshAccounts(): void;
  /** Undefined entry means "never read" or "being read again on request". */
  forgeStatuses: Partial<Record<ForgeProvider, ForgeStatusLoad>>;
  loadTools(): void;
  refreshTools(): void;
  loadForges(): void;
  refreshForges(): void;
  refreshForge(provider: ForgeProvider): void;
  /** Forgets every probe and re-reads what screens already show; for a daemon reconnect. */
  revalidate(): void;
};

// Bookkeeping that never renders: request generations, read times and single-flight probes.
let toolsRun = 0;
let toolsReadAt: number | undefined;
let accountRun = 0;
const accountIds = new Set<string>();
const accountGeneration = new Map<string, number>();
const accountReadAt = new Map<string, number>();
const accountPending = new Set<string>();
const forgeRun: Record<ForgeProvider, number> = { github: 0, gitlab: 0, gitea: 0, forgejo: 0 };
const forgeReadAt: Partial<Record<ForgeProvider, number>> = {};
const forgePending = new Set<ForgeProvider>();

export const useEnvironmentStore = create<EnvironmentState>()((set, get) => {
  function readTools(force: boolean) {
    if (get().toolsLoading) return;
    if (!force && toolsReadAt !== undefined && Date.now() - toolsReadAt < freshFor) return;
    const run = ++toolsRun;

    // Cached rows stay on screen while they are read again.
    set({ toolsLoading: true, toolsError: undefined });
    void desktop.tools().then(
      (tools) => {
        if (run !== toolsRun) return;
        toolsReadAt = Date.now();
        set({ tools, toolsLoading: false, toolsError: undefined });
      },
      (failure) => {
        // Not cached: a transport failure is retried at the next mount.
        if (run === toolsRun) set({ toolsLoading: false, toolsError: userMessage(failure) });
      },
    );
  }

  function readAccount(id: string, force: boolean) {
    if (!accountIds.has(id) || accountPending.has(id)) return;
    const readAt = accountReadAt.get(id);

    if (!force && readAt !== undefined && Date.now() - readAt < freshFor) return;
    const run = ++accountRun;

    accountGeneration.set(id, run);
    accountPending.add(id);
    set((state) => ({
      accountStatuses: {
        ...state.accountStatuses,
        [id]: { status: state.accountStatuses[id]?.status, loading: true },
      },
    }));

    void desktop.agentAccountStatus(id).then(
      (status) => {
        if (accountGeneration.get(id) !== run || !accountIds.has(id)) return;
        accountPending.delete(id);
        accountReadAt.set(id, Date.now());
        set((state) => ({
          accountStatuses: { ...state.accountStatuses, [id]: { status, loading: false } },
        }));
      },
      (failure) => {
        if (accountGeneration.get(id) !== run || !accountIds.has(id)) return;
        accountPending.delete(id);
        accountReadAt.delete(id);
        set((state) => ({
          accountStatuses: {
            ...state.accountStatuses,
            [id]: {
              status: state.accountStatuses[id]?.status,
              loading: false,
              error: userMessage(failure),
            },
          },
        }));
      },
    );
  }

  function settle(provider: ForgeProvider, run: number, status: ForgeStatusLoad) {
    if (run !== forgeRun[provider]) return;
    forgePending.delete(provider);
    // A missing or unavailable CLI is a real answer; a failed request is asked again.
    forgeReadAt[provider] = status.cli === "failed" ? undefined : Date.now();
    set((state) => ({ forgeStatuses: { ...state.forgeStatuses, [provider]: status } }));
  }

  function readForge(provider: ForgeProvider, force: boolean) {
    const readAt = forgeReadAt[provider];

    if (forgePending.has(provider)) return;
    if (!force && readAt !== undefined && Date.now() - readAt < freshFor) return;
    const run = ++forgeRun[provider];

    forgePending.add(provider);

    // An explicit refresh shows the checking state again; a stale re-read stays invisible.
    if (force)
      set((state) => ({ forgeStatuses: { ...state.forgeStatuses, [provider]: undefined } }));

    void desktop.forgeStatus(provider).then(
      (status) => settle(provider, run, status),
      (failure) => settle(provider, run, { cli: "failed", message: userMessage(failure) }),
    );
  }

  return {
    tools: undefined,
    toolsLoading: false,
    toolsError: undefined,
    accountStatuses: {},
    syncAccounts: (ids) => {
      if (ids.length === accountIds.size && ids.every((id) => accountIds.has(id))) return;
      const next = new Set(ids);

      for (const id of accountIds) {
        if (next.has(id)) continue;
        accountGeneration.delete(id);
        accountReadAt.delete(id);
        accountPending.delete(id);
      }

      accountIds.clear();

      for (const id of next) accountIds.add(id);
      set((state) => ({
        accountStatuses: Object.fromEntries(
          Object.entries(state.accountStatuses).filter(([id]) => next.has(id)),
        ),
      }));
    },
    loadAccounts: () => {
      for (const id of accountIds) readAccount(id, false);
    },
    refreshAccounts: () => {
      for (const id of accountIds) readAccount(id, true);
    },
    forgeStatuses: {},
    loadTools: () => readTools(false),
    refreshTools: () => readTools(true),
    // Each forge answers independently; a slow CLI doesn't hold up the others.
    loadForges: () => {
      for (const provider of forgeProviders) readForge(provider, false);
    },
    refreshForges: () => {
      for (const provider of forgeProviders) readForge(provider, true);
    },
    refreshForge: (provider) => readForge(provider, true),
    revalidate: () => {
      toolsRun++;
      toolsReadAt = undefined;
      accountGeneration.clear();
      accountReadAt.clear();
      accountPending.clear();

      for (const provider of forgeProviders) {
        forgeRun[provider]++;
        delete forgeReadAt[provider];
      }

      forgePending.clear();
      set({ toolsLoading: false });

      // Only what a screen already loaded is read again.
      if (get().tools !== undefined) readTools(true);
      for (const id of accountIds)
        if (get().accountStatuses[id] !== undefined) readAccount(id, true);

      for (const provider of forgeProviders)
        if (get().forgeStatuses[provider] !== undefined) readForge(provider, true);
    },
  };
});
