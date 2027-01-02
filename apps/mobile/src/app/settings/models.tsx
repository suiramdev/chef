import { effortLabels } from "@chef/client-runtime/agent-models";
import {
  clockTime,
  describeAccount,
  describeRoute,
  fallbacksOf,
  modelOrder,
  type OrderedModel,
  routeOf,
} from "@chef/client-runtime/model-accounts";
import { plural } from "@chef/client-runtime/plural";
import { isInstalled } from "@chef/client-runtime/provider-setup";
import {
  type AgentAccountSettings,
  defaultAutoEffortCeiling,
  effortLevelOrder,
  limitStatus,
  modelFallbackLimit,
  type ProviderUsage,
} from "@chef/domain";
import type { AgentAccountProvidersCommand } from "@chef/protocol";
import { router } from "expo-router";
import { useState } from "react";

import { useNow } from "../../model/clock";
import { effortText, modelLabel, providerIdOf, useModels } from "../../model/models";
import { useRemote, useSend } from "../../model/remote";
import {
  AccountRowView,
  AccountSheet,
  ModelsView,
  OrderedModelSheet,
  OrderedModelView,
  PolicyRowView,
  UsageView,
  UsageWindowView,
} from "../../screens/settings/models-view";
import { useSave } from "../../settings/parts";
import { type LoginTarget, ProviderLoginSheet } from "../../settings/provider-login";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Empty } from "../../ui/feedback";
import { Row } from "../../ui/list";
import { PickSheet } from "../../ui/pick-sheet";
import { ProviderLogo } from "../../ui/provider-logo";

const policies = ["switchAccounts", "switchModels", "billedLast"] as const;

const modelChoices = {
  title: {
    title: "Title model",
    standard: "Same as first model",
    setting: "titleModel",
    command: "set-agent-account-title-model",
  },
  exploration: {
    title: "Exploration model",
    standard: "Same as the agent",
    setting: "explorationModel",
    command: "set-agent-account-exploration-model",
  },
} as const;

type ModelChoice = keyof typeof modelChoices;

const moved = <Item,>(items: ReadonlyArray<Item>, from: number, to: number) => {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));

  return next;
};

const highestUse = (usage: ProviderUsage | null | undefined): number | undefined => {
  const used = usage?.windows.flatMap(({ usedPercent }) => usedPercent ?? []) ?? [];

  return used.length > 0 ? Math.max(...used) : undefined;
};

function Usage({ usage, now }: { readonly usage: ProviderUsage; readonly now: number }) {
  return (
    <UsageView>
      {usage.windows.map((window) => (
        <UsageWindowView
          key={window.label}
          label={window.label}
          used={window.usedPercent}
          status={limitStatus(window)}
          resets={window.resetsAt ? clockTime(window.resetsAt, now) : null}
        />
      ))}
    </UsageView>
  );
}

function Models({
  environment,
  editable,
  settings,
}: ServerPage & { readonly settings: AgentAccountSettings }) {
  const now = useNow();
  const { agentAccountId } = settings;
  const catalog = useModels(environment);
  const remote = useRemote(
    environment.key,
    { type: "agent-account-providers", agentAccountId },
    "agent-account-providers",
    { timeoutMs: 30_000 },
  );

  const { save } = useSave(environment.key);
  const { busy, pending, send } = useSend(environment.key);
  const [openModel, setOpenModel] = useState<string | null>(null);
  const [openAccount, setOpenAccount] = useState<{
    readonly provider: string;
    readonly account: string;
  } | null>(null);

  const [picking, setPicking] = useState<"fallback" | ModelChoice | "ceiling" | null>(null);
  const choice = picking === "title" || picking === "exploration" ? modelChoices[picking] : null;
  const [login, setLogin] = useState<LoginTarget | null>(null);
  const [name, setName] = useState("");
  const providers = remote.value?.providers.providers ?? [];
  const connected = providers.filter(
    (provider) => provider.configured || (provider.accounts?.length ?? 0) > 0,
  );

  const fallbacks = fallbacksOf(settings);
  const order = modelOrder(settings);
  const routes = order.map(({ id }) => routeOf(id, providers, fallbacks));
  const reachable = fallbacks.switchModels ? routes : routes.slice(0, 1);
  const current = reachable.findIndex(({ usable }) => usable);
  const chosen = order.findIndex((entry) => entry.id === openModel);
  const chosenModel = catalog.models.find((model) => model.id === openModel);
  const item = order[chosen];
  const provider = providers.find((entry) => entry.id === openAccount?.provider);
  const accounts = provider?.accounts ?? [];
  const at = accounts.findIndex((entry) => entry.id === openAccount?.account);
  const account = accounts[at];
  const ceilings = (
    catalog.standard.model?.effortLevels.length
      ? catalog.standard.model.effortLevels
      : effortLevelOrder
  ).filter((level) => level !== "off" && level !== "minimal");

  const saveOrder = async (next: ReadonlyArray<OrderedModel>) => {
    const [first, ...rest] = next;
    const done = await save({
      type: "set-agent-account-fallbacks",
      agentAccountId,
      fallbacks: {
        ...fallbacks,
        models: rest.map((entry) => ({ model: entry.id, effort: entry.effort })),
      },
    });

    if (done)
      await save({
        type: "set-agent-account-default",
        agentAccountId,
        model: first?.id ?? null,
        effort: first?.auto ? null : (first?.effort ?? null),
        effortAuto: first?.auto ?? false,
      });
  };

  const changeAccounts = async (command: AgentAccountProvidersCommand, tag: string) => {
    const done = await send(command, "agent-account-providers", { tag, timeoutMs: 60_000 });

    if (done) await remote.refresh();

    return done !== null;
  };

  const changeAccount = (
    patch: { readonly name: string } | { readonly paused: boolean },
    tag: string,
  ) => {
    if (account)
      void changeAccounts(
        { type: "update-provider-account", agentAccountId, accountId: account.id, ...patch },
        tag,
      );
  };

  return (
    <ModelsView
      models={order.map((entry, index) => {
        const route = routes[index];
        const skipped = !fallbacks.switchModels && index > 0;

        return (
          <OrderedModelView
            key={entry.id}
            provider={providerIdOf(entry.id)}
            name={modelLabel(catalog, entry.id)}
            inUse={index === current}
            detail={
              skipped
                ? "Not used while switching models is off"
                : route && remote.value
                  ? describeRoute(route, index === current, now)
                  : undefined
            }
            effort={entry.auto ? "Auto" : effortText(entry.effort)}
            usable={!(remote.value && (skipped || !route?.usable))}
            onPress={editable ? () => setOpenModel(entry.id) : undefined}
          />
        );
      })}
      firstModel={order.length === 0}
      onAddModel={
        editable && order.length <= modelFallbackLimit ? () => setPicking("fallback") : undefined
      }
      editable={editable}
      refreshing={pending === "usage"}
      busy={busy}
      onRefreshUsage={() =>
        void changeAccounts({ type: "refresh-provider-usage", agentAccountId }, "usage")
      }
      problem={remote.value ? null : remote.error}
      loading={!remote.value}
      onRetry={() => void remote.refresh()}
      accounts={connected.flatMap((entry) =>
        entry.accounts && entry.accounts.length > 0
          ? entry.accounts.map((known) => (
              <AccountRowView
                key={known.id}
                provider={entry.id}
                name={known.name}
                state={known.state}
                detail={`${entry.name} · ${describeAccount(known)}`}
                used={highestUse(known.usage)}
                onPress={() => {
                  setOpenAccount({ provider: entry.id, account: known.id });
                  setName(known.name);
                }}
              />
            ))
          : [
              <AccountRowView
                key={entry.id}
                provider={entry.id}
                name={entry.name}
                detail={`${entry.source ?? "Set outside Chef"}. An account you add here is used instead.`}
              />,
              ...(entry.usage && entry.usage.windows.length > 0
                ? [<Usage key={`${entry.id}-usage`} usage={entry.usage} now={now} />]
                : []),
            ],
      )}
      noAgent={remote.value !== undefined && !providers.some(isInstalled)}
      onAddAccount={() => setLogin({ kind: "add" })}
      policies={policies.map((policy) => (
        <PolicyRowView
          key={policy}
          policy={policy}
          value={fallbacks[policy]}
          editable={editable}
          onChange={(value) =>
            save({
              type: "set-agent-account-fallbacks",
              agentAccountId,
              fallbacks: { ...fallbacks, [policy]: value },
            })
          }
        />
      ))}
      titleModel={
        settings.titleModel ? modelLabel(catalog, settings.titleModel) : modelChoices.title.standard
      }
      onTitleModel={() => setPicking("title")}
      explorationModel={
        settings.explorationModel
          ? modelLabel(catalog, settings.explorationModel)
          : modelChoices.exploration.standard
      }
      onExplorationModel={() => setPicking("exploration")}
      effortLimit={
        catalog.hasClassifier
          ? effortLabels[settings.autoEffortCeiling ?? defaultAutoEffortCeiling]
          : undefined
      }
      onEffortLimit={() => setPicking("ceiling")}
      picker={`${catalog.models.filter((model) => model.enabled).length} of ${plural(catalog.models.length, "model")}`}
      onPicker={() => router.push("/settings/model-list")}
      sheets={
        <>
          <OrderedModelSheet
            open={item !== undefined}
            name={modelLabel(catalog, openModel)}
            index={chosen}
            count={order.length}
            onClose={() => setOpenModel(null)}
            onMove={(to) => {
              setOpenModel(null);
              void saveOrder(moved(order, chosen, to));
            }}
            onRemove={() => {
              setOpenModel(null);
              void saveOrder(order.filter((entry) => entry.id !== openModel));
            }}
            efforts={
              chosenModel && chosenModel.effortLevels.length > 0
                ? [
                    { label: chosen === 0 ? "Default" : "Same effort", effort: null, auto: false },
                    ...(chosen === 0 && catalog.hasClassifier
                      ? [{ label: "Auto", effort: null, auto: true }]
                      : []),
                    ...chosenModel.effortLevels.map((effort) => ({
                      label: effortLabels[effort],
                      effort,
                      auto: false,
                    })),
                  ].map(({ label, effort, auto }) => (
                    <Row
                      key={label}
                      title={label}
                      trail={item?.auto === auto && item.effort === effort ? "check" : undefined}
                      onPress={() => {
                        setOpenModel(null);
                        void saveOrder(
                          order.map((entry) =>
                            entry.id === openModel ? { ...entry, effort, auto } : entry,
                          ),
                        );
                      }}
                    />
                  ))
                : null
            }
          />
          <AccountSheet
            open={account !== undefined}
            account={account?.name}
            name={name}
            state={account?.state}
            method={account?.method}
            editable={editable}
            index={at}
            count={accounts.length}
            renaming={pending === "rename"}
            usage={
              account?.usage && account.usage.windows.length > 0 ? (
                <Usage usage={account.usage} now={now} />
              ) : null
            }
            onName={setName}
            onClose={() => setOpenAccount(null)}
            onSaveName={() => changeAccount({ name: name.trim() }, "rename")}
            onMove={(to) => {
              if (!provider) return;
              setOpenAccount(null);
              void changeAccounts(
                {
                  type: "order-provider-accounts",
                  agentAccountId,
                  providerId: provider.id,
                  accountIds: moved(
                    accounts.map((entry) => entry.id),
                    at,
                    to,
                  ),
                },
                "order",
              );
            }}
            onSignIn={() => {
              if (!provider || !account) return;
              setOpenAccount(null);
              setLogin({ kind: "sign-in", provider, account });
            }}
            onPause={() => {
              setOpenAccount(null);
              changeAccount({ paused: account?.state !== "paused" }, "pause");
            }}
            onRemove={() => {
              if (!provider || !account) return;
              setOpenAccount(null);
              void changeAccounts(
                {
                  type: "sign-out-agent-account-provider",
                  agentAccountId,
                  providerId: provider.id,
                  accountId: account.id,
                },
                "remove",
              );
            }}
          />
          <PickSheet<string | null>
            open={picking === "fallback" || choice !== null}
            title={choice?.title ?? "Add a model"}
            search="Search models"
            value={choice ? (settings[choice.setting] ?? null) : undefined}
            options={[
              ...(choice ? [{ value: null, label: choice.standard }] : []),
              ...catalog.models
                .filter(
                  (model) =>
                    model.enabled &&
                    (choice !== null || !order.some((entry) => entry.id === model.id)),
                )
                .map((model) => ({
                  value: model.id,
                  label: model.name,
                  detail: model.id,
                  media: <ProviderLogo provider={providerIdOf(model.id)} />,
                })),
            ]}
            empty={
              catalog.error ?? "No models. Sign in to Claude Code, Codex or another agent first."
            }
            onClose={() => setPicking(null)}
            onPick={(id) => {
              setPicking(null);

              if (choice) void save({ type: choice.command, agentAccountId, model: id });
              else if (id) void saveOrder([...order, { id, effort: null, auto: false }]);
            }}
          />
          <PickSheet
            open={picking === "ceiling"}
            title="Auto effort limit"
            value={settings.autoEffortCeiling ?? defaultAutoEffortCeiling}
            options={ceilings.map((level) => ({ value: level, label: effortLabels[level] }))}
            onClose={() => setPicking(null)}
            onPick={(ceiling) => {
              setPicking(null);
              void save({ type: "set-agent-account-auto-effort-ceiling", agentAccountId, ceiling });
            }}
          />
          {login ? (
            <ProviderLoginSheet
              environmentKey={environment.key}
              agentAccountId={agentAccountId}
              providers={providers}
              target={login}
              onClose={(changed) => {
                setLogin(null);

                if (!changed) return;
                void remote.refresh();
                void catalog.refresh();
              }}
            />
          ) : null}
        </>
      }
    />
  );
}

export default function ModelsScreen() {
  return (
    <ServerPageScreen title="Models and accounts">
      {(page) => {
        const [account] = page.snapshot.agentAccounts;
        const settings = page.snapshot.agentAccountSettings.find(
          (entry) => entry.agentAccountId === account?.id,
        );

        return settings ? (
          <Models key={page.environment.key} {...page} settings={settings} />
        ) : (
          <Empty icon="model" title="No models on this server" />
        );
      }}
    </ServerPageScreen>
  );
}
