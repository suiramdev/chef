import type {
  AgentAccountLogin,
  AgentAccountModels,
  AgentAccountProviders,
  AgentAccountStatus,
  ForgeProvider,
  ForgeStatus,
  LocalTool,
  ModelProviderLoginMethod,
} from "@chef/domain";
import type { AgentAccountLoginCommand, AgentAccountProvidersCommand } from "@chef/protocol";
import { createStore, useStore } from "zustand";

import { desktop, localServerId, useDesktopState, userMessage } from "../api";

export type ForgeStatusLoad = ForgeStatus | { cli: "failed"; message: string };

export interface AgentAccountStatusLoad {
  status?: AgentAccountStatus;
  loading: boolean;
  error?: string;
}

export interface AgentAccountLoginAttempt {
  providerId: string;
  method: ModelProviderLoginMethod;
}

export interface AgentAccountLoginLoad {
  login?: AgentAccountLogin;
  pending: "start" | "answer" | "cancel" | null;
  provider?: AgentAccountLoginAttempt;
  error?: string;
}

export type ProviderLoginAccount = Extract<
  AgentAccountLoginCommand,
  { type: "start-agent-account-login" }
>["account"];

export interface AgentAccountModelsLoad {
  models?: AgentAccountModels;
  loading: boolean;
  error?: string;
}

export interface AgentAccountProvidersLoad {
  providers?: AgentAccountProviders;
  loading: boolean;
  error?: string;
}

export const forgeProviders = ["github", "gitlab", "gitea", "forgejo"] as const;

const freshFor = 60_000;

type EnvironmentState = {
  tools: ReadonlyArray<LocalTool> | undefined;
  toolsLoading: boolean;
  toolsError: string | undefined;
  accountStatuses: Partial<Record<string, AgentAccountStatusLoad>>;
  syncAccounts(ids: readonly string[]): void;
  loadAccounts(): void;
  refreshAccounts(): void;
  accountLogins: Partial<Record<string, AgentAccountLoginLoad>>;
  startProviderLogin(
    agentAccountId: string,
    providerId: string,
    method: ModelProviderLoginMethod,
    account?: ProviderLoginAccount,
  ): void;
  answerLoginPrompt(agentAccountId: string, promptId: string, value: string): void;
  cancelLogin(agentAccountId: string): void;
  receiveLogin(login: AgentAccountLogin): void;
  forgeStatuses: Partial<Record<ForgeProvider, ForgeStatusLoad>>;
  loadTools(): void;
  refreshTools(): void;
  accountModels: Partial<Record<string, AgentAccountModelsLoad>>;
  loadAccountModels(agentAccountId: string): void;
  refreshAccountModels(agentAccountId: string): void;
  accountProviders: Partial<Record<string, AgentAccountProvidersLoad>>;
  loadAccountProviders(agentAccountId: string): void;
  refreshAccountProviders(agentAccountId: string): void;
  changeProviders(command: AgentAccountProvidersCommand): Promise<void>;
  loadForges(): void;
  refreshForges(): void;
  refreshForge(provider: ForgeProvider): void;
  revalidate(): void;
};

function createEnvironment(serverId: string) {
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
  let modelsRun = 0;
  const modelsGeneration = new Map<string, number>();
  const modelsReadAt = new Map<string, number>();
  const modelsPending = new Set<string>();
  let providersRun = 0;
  const providersGeneration = new Map<string, number>();
  const providersReadAt = new Map<string, number>();
  const providersPending = new Set<string>();

  return createStore<EnvironmentState>()((set, get) => {
    function readTools(force: boolean) {
      if (get().toolsLoading) return;
      if (!force && toolsReadAt !== undefined && Date.now() - toolsReadAt < freshFor) return;
      const run = ++toolsRun;

      set({ toolsLoading: true, toolsError: undefined });
      void desktop.tools(serverId).then(
        (tools) => {
          if (run !== toolsRun) return;
          toolsReadAt = Date.now();
          set({ tools, toolsLoading: false, toolsError: undefined });
        },
        (failure) => {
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

    function setLogin(
      agentAccountId: string,
      update: (current?: AgentAccountLoginLoad) => AgentAccountLoginLoad,
    ) {
      set((state) => ({
        accountLogins: {
          ...state.accountLogins,
          [agentAccountId]: update(state.accountLogins[agentAccountId]),
        },
      }));
    }

    function requestLogin(
      agentAccountId: string,
      pending: NonNullable<AgentAccountLoginLoad["pending"]>,
      command: () => Promise<AgentAccountLogin>,
      attempt?: AgentAccountLoginAttempt,
    ) {
      if (get().accountLogins[agentAccountId]?.pending) return;
      setLogin(agentAccountId, (previous) => ({
        login: pending === "start" ? undefined : previous?.login,
        pending,
        provider: pending === "start" ? attempt : previous?.provider,
      }));

      void command().then(
        (reply) =>
          setLogin(agentAccountId, (previous) => ({
            login: pending === "cancel" ? reply : (previous?.login ?? reply),
            pending: null,
            provider: previous?.provider,
          })),
        (failure) =>
          setLogin(agentAccountId, (previous) => ({
            login: previous?.login,
            pending: null,
            provider: previous?.provider,
            error: userMessage(failure),
          })),
      );
    }

    function settle(provider: ForgeProvider, run: number, status: ForgeStatusLoad) {
      if (run !== forgeRun[provider]) return;
      forgePending.delete(provider);
      forgeReadAt[provider] = status.cli === "failed" ? undefined : Date.now();
      set((state) => ({ forgeStatuses: { ...state.forgeStatuses, [provider]: status } }));
    }

    function readForge(provider: ForgeProvider, force: boolean) {
      const readAt = forgeReadAt[provider];

      if (forgePending.has(provider)) return;
      if (!force && readAt !== undefined && Date.now() - readAt < freshFor) return;
      const run = ++forgeRun[provider];

      forgePending.add(provider);

      if (force)
        set((state) => ({ forgeStatuses: { ...state.forgeStatuses, [provider]: undefined } }));

      void desktop.forgeStatus(provider, serverId).then(
        (status) => settle(provider, run, status),
        (failure) => settle(provider, run, { cli: "failed", message: userMessage(failure) }),
      );
    }

    function readModels(id: string, force: boolean) {
      if (!accountIds.has(id) || modelsPending.has(id)) return;
      const readAt = modelsReadAt.get(id);

      if (!force && readAt !== undefined && Date.now() - readAt < freshFor) return;
      const run = ++modelsRun;

      modelsGeneration.set(id, run);
      modelsPending.add(id);
      set((state) => ({
        accountModels: {
          ...state.accountModels,
          [id]: { models: state.accountModels[id]?.models, loading: true },
        },
      }));

      const settle = (load: AgentAccountModelsLoad) => {
        if (modelsGeneration.get(id) !== run || !accountIds.has(id)) return;
        modelsPending.delete(id);

        if (load.error === undefined) modelsReadAt.set(id, Date.now());
        else modelsReadAt.delete(id);

        set((state) => ({ accountModels: { ...state.accountModels, [id]: load } }));
      };

      void desktop.agentAccountModels(id).then(
        (models) => settle({ models, loading: false }),
        (failure) =>
          settle({
            models: get().accountModels[id]?.models,
            loading: false,
            error: userMessage(failure),
          }),
      );
    }

    function setProviders(
      id: string,
      update: (current?: AgentAccountProvidersLoad) => AgentAccountProvidersLoad,
    ) {
      set((state) => ({
        accountProviders: { ...state.accountProviders, [id]: update(state.accountProviders[id]) },
      }));
    }

    function readProviders(id: string, force: boolean) {
      if (!accountIds.has(id) || (providersPending.has(id) && !force)) return;
      const readAt = providersReadAt.get(id);

      if (!force && readAt !== undefined && Date.now() - readAt < freshFor) return;
      const run = ++providersRun;

      providersGeneration.set(id, run);
      providersPending.add(id);
      setProviders(id, (current) => ({
        providers: current?.providers,
        loading: true,
      }));

      void desktop.agentAccountProviders(id).then(
        (providers) => {
          if (providersGeneration.get(id) !== run || !accountIds.has(id)) return;
          providersPending.delete(id);
          providersReadAt.set(id, Date.now());
          setProviders(id, () => ({
            providers,
            loading: false,
          }));
        },
        (failure) => {
          if (providersGeneration.get(id) !== run || !accountIds.has(id)) return;
          providersPending.delete(id);
          providersReadAt.delete(id);
          setProviders(id, (current) => ({
            providers: current?.providers,
            loading: false,
            error: userMessage(failure),
          }));
        },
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
          modelsGeneration.delete(id);
          modelsReadAt.delete(id);
          modelsPending.delete(id);
          providersGeneration.delete(id);
          providersReadAt.delete(id);
          providersPending.delete(id);
        }

        accountIds.clear();

        for (const id of next) accountIds.add(id);
        set((state) => ({
          accountStatuses: Object.fromEntries(
            Object.entries(state.accountStatuses).filter(([id]) => next.has(id)),
          ),
          accountLogins: Object.fromEntries(
            Object.entries(state.accountLogins).filter(([id]) => next.has(id)),
          ),
          accountModels: Object.fromEntries(
            Object.entries(state.accountModels).filter(([id]) => next.has(id)),
          ),
          accountProviders: Object.fromEntries(
            Object.entries(state.accountProviders).filter(([id]) => next.has(id)),
          ),
        }));
      },
      loadAccounts: () => {
        for (const id of accountIds) readAccount(id, false);
      },
      refreshAccounts: () => {
        for (const id of accountIds) readAccount(id, true);
      },
      accountLogins: {},
      startProviderLogin: (agentAccountId, providerId, method, account) =>
        requestLogin(
          agentAccountId,
          "start",
          () =>
            desktop.agentAccountLogin({
              type: "start-agent-account-login",
              agentAccountId,
              provider: { providerId, method },
              account,
            }),
          { providerId, method },
        ),
      answerLoginPrompt: (agentAccountId, promptId, value) =>
        requestLogin(agentAccountId, "answer", () =>
          desktop.agentAccountLogin({
            type: "answer-agent-account-login-prompt",
            agentAccountId,
            promptId,
            value,
          }),
        ),
      cancelLogin: (agentAccountId) =>
        requestLogin(agentAccountId, "cancel", () =>
          desktop.agentAccountLogin({ type: "cancel-agent-account-login", agentAccountId }),
        ),
      receiveLogin: (login) => {
        const id = login.agentAccountId;

        if (!accountIds.has(id)) return;
        const attempt = get().accountLogins[id]?.provider;

        if (
          login.status !== "waiting" &&
          attempt &&
          login.provider &&
          (login.provider.providerId !== attempt.providerId ||
            login.provider.method !== attempt.method)
        )
          return;

        setLogin(id, (current) => ({
          login,
          pending: login.status === "waiting" ? (current?.pending ?? null) : null,
          provider: login.provider
            ? { providerId: login.provider.providerId, method: login.provider.method }
            : current?.provider,
        }));

        if (login.status !== "completed") return;
        readAccount(id, true);

        if (!login.provider) return;
        readProviders(id, true);

        if (get().accountModels[id] !== undefined) readModels(id, true);
      },
      forgeStatuses: {},
      loadTools: () => readTools(false),
      refreshTools: () => readTools(true),
      accountModels: {},
      loadAccountModels: (id) => readModels(id, false),
      refreshAccountModels: (id) => readModels(id, true),
      accountProviders: {},
      loadAccountProviders: (id) => readProviders(id, false),
      refreshAccountProviders: (id) => readProviders(id, true),
      changeProviders: async (command) => {
        const id = command.agentAccountId;
        const providers = await desktop.changeAgentAccountProviders(command);

        if (!accountIds.has(id)) return;
        providersGeneration.set(id, ++providersRun);
        providersPending.delete(id);
        providersReadAt.set(id, Date.now());
        setProviders(id, () => ({ providers, loading: false }));

        readAccount(id, true);

        if (get().accountModels[id] === undefined) return;
        modelsPending.delete(id);
        readModels(id, true);
      },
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
        set({ accountLogins: {} });

        for (const provider of forgeProviders) {
          forgeRun[provider]++;
          delete forgeReadAt[provider];
        }

        forgePending.clear();
        set({ toolsLoading: false });

        modelsGeneration.clear();
        modelsReadAt.clear();
        modelsPending.clear();
        providersGeneration.clear();
        providersReadAt.clear();
        providersPending.clear();

        for (const id of accountIds)
          if (get().accountModels[id] !== undefined) readModels(id, true);

        for (const id of accountIds)
          if (get().accountProviders[id] !== undefined) readProviders(id, true);

        if (get().tools !== undefined) readTools(true);
        for (const id of accountIds)
          if (get().accountStatuses[id] !== undefined) readAccount(id, true);

        for (const provider of forgeProviders)
          if (get().forgeStatuses[provider] !== undefined) readForge(provider, true);
      },
    };
  });
}

const environments = new Map<string, ReturnType<typeof createEnvironment>>();

export function environmentStore(serverId: string = localServerId) {
  const existing = environments.get(serverId);

  if (existing) return existing;
  const created = createEnvironment(serverId);

  environments.set(serverId, created);

  return created;
}

export function useEnvironmentStore(): EnvironmentState;
export function useEnvironmentStore<Value>(selector: (state: EnvironmentState) => Value): Value;
export function useEnvironmentStore<Value>(
  selector?: (state: EnvironmentState) => Value,
): EnvironmentState | Value {
  const { server } = useDesktopState();

  return useStore(environmentStore(server?.id), (state) => (selector ? selector(state) : state));
}
