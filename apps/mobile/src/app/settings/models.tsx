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
import {
  type AgentAccountSettings,
  defaultAutoEffortCeiling,
  effortLevelOrder,
  modelFallbackLimit,
  type ProviderAccount,
} from "@chef/domain";
import type { AgentAccountProvidersCommand } from "@chef/protocol";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../../lib/theme";
import { useNow } from "../../model/clock";
import { effortText, modelLabel, providerIdOf, useModels } from "../../model/models";
import { useRemote, useSend } from "../../model/remote";
import { SwitchRow, useSave } from "../../settings/parts";
import { type LoginTarget, ProviderLoginSheet } from "../../settings/provider-login";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Button } from "../../ui/controls";
import { Banner, Empty, Loading, Pill, Problem } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { PickSheet } from "../../ui/pick-sheet";
import { ProviderLogo } from "../../ui/provider-logo";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";

const policies = [
  {
    key: "switchAccounts",
    title: "Switch to the next account",
    detail: "Same model, next account from the same provider.",
  },
  {
    key: "switchModels",
    title: "Then switch to the next model",
    detail: "Off pauses the conversation until a quota resets.",
  },
  {
    key: "billedLast",
    title: "Keep accounts billed per use for last",
    detail: "Uses up your plans first, then asks before it spends on an API key.",
  },
] as const;

const moved = <Item,>(items: ReadonlyArray<Item>, from: number, to: number) => {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));

  return next;
};

function MoveRows({
  index,
  count,
  onMove,
}: {
  readonly index: number;
  readonly count: number;
  readonly onMove: (to: number) => void;
}) {
  return (
    <>
      {index > 0 ? <Row title="Use first" icon="star" onPress={() => onMove(0)} /> : null}
      {index > 1 ? <Row title="Move up" icon="arrow-up" onPress={() => onMove(index - 1)} /> : null}
      {index < count - 1 ? (
        <Row title="Move down" icon="arrow-down" onPress={() => onMove(index + 1)} />
      ) : null}
    </>
  );
}

function Usage({ account, now }: { readonly account: ProviderAccount; readonly now: number }) {
  const styles = useStyles();
  const windows = account.usage?.windows ?? [];

  if (windows.length === 0) return null;

  return (
    <View style={styles.usage}>
      {windows.map((window) => (
        <View key={window.label} style={styles.window}>
          <View style={styles.line}>
            <Txt variant="small">{window.label}</Txt>
            <Txt variant="small" tone="mutedForeground">
              {`${Math.round(window.usedPercent)}% used${
                window.resetsAt ? `, resets ${clockTime(window.resetsAt, now)}` : ""
              }`}
            </Txt>
          </View>
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                window.usedPercent >= 90 && styles.full,
                { width: `${Math.min(100, Math.max(0, window.usedPercent))}%` },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

const accountStates = {
  ready: null,
  "used-up": "Used up",
  "signed-out": "Signed out",
  paused: "Paused",
} as const satisfies Record<ProviderAccount["state"], string | null>;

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

  const [picking, setPicking] = useState<"fallback" | "title" | "ceiling" | null>(null);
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

  return (
    <>
      <SectionHeader title="Model order" />
      <Group>
        {order.map((entry, index) => {
          const route = routes[index];
          const skipped = !fallbacks.switchModels && index > 0;

          return (
            <Row
              key={entry.id}
              media={<ProviderLogo provider={providerIdOf(entry.id)} />}
              title={modelLabel(catalog, entry.id)}
              badge={index === current ? <Pill label="In use" tone="good" /> : undefined}
              detail={
                skipped
                  ? "Not used while switching models is off"
                  : route && remote.value
                    ? describeRoute(route, index === current, now)
                    : undefined
              }
              value={entry.auto ? "Auto" : effortText(entry.effort)}
              tone={remote.value && (skipped || !route?.usable) ? "dim" : "default"}
              trail={editable ? "forward" : undefined}
              onPress={editable ? () => setOpenModel(entry.id) : undefined}
            />
          );
        })}
        {editable && order.length <= modelFallbackLimit ? (
          <Row
            icon="add"
            title={order.length === 0 ? "Choose a first model" : "Add fallback model"}
            onPress={() => setPicking("fallback")}
          />
        ) : null}
      </Group>
      <Note>New conversations start with the first model. The others are fallbacks.</Note>
      <SectionHeader
        title="Accounts"
        action={
          editable ? (
            <Button
              label="Refresh usage"
              size="sm"
              tone="ghost"
              busy={pending === "usage"}
              disabled={busy}
              onPress={() =>
                void changeAccounts({ type: "refresh-provider-usage", agentAccountId }, "usage")
              }
            />
          ) : undefined
        }
      />
      {remote.error && !remote.value ? (
        <Problem message={remote.error} onRetry={() => void remote.refresh()} />
      ) : !remote.value ? (
        <Loading label="Loading accounts" />
      ) : (
        <Group>
          {connected.flatMap((entry) =>
            entry.accounts && entry.accounts.length > 0
              ? entry.accounts.map((known) => (
                  <Row
                    key={known.id}
                    media={<ProviderLogo provider={entry.id} />}
                    title={known.name}
                    badge={
                      accountStates[known.state] ? (
                        <Pill label={accountStates[known.state] ?? ""} tone="warn" />
                      ) : undefined
                    }
                    detail={`${entry.name} · ${describeAccount(known)}`}
                    value={
                      known.usage?.windows[0]
                        ? `${Math.round(Math.max(...known.usage.windows.map((window) => window.usedPercent)))}%`
                        : undefined
                    }
                    trail="forward"
                    onPress={() => {
                      setOpenAccount({ provider: entry.id, account: known.id });
                      setName(known.name);
                    }}
                  />
                ))
              : [
                  <Row
                    key={entry.id}
                    media={<ProviderLogo provider={entry.id} />}
                    title={entry.name}
                    detail={`${entry.source ?? "Set outside Chef"}. An account you add here is used instead.`}
                  />,
                ],
          )}
          {editable ? (
            <Row icon="add" title="Add an account" onPress={() => setLogin({ kind: "add" })} />
          ) : null}
        </Group>
      )}
      <SectionHeader title="When a quota runs out" />
      <Group>
        {policies.map(({ key, title, detail }) => (
          <SwitchRow
            key={key}
            title={title}
            detail={detail}
            value={fallbacks[key]}
            disabled={!editable}
            onChange={(value) =>
              save({
                type: "set-agent-account-fallbacks",
                agentAccountId,
                fallbacks: { ...fallbacks, [key]: value },
              })
            }
          />
        ))}
      </Group>
      <SectionHeader title="More" />
      <Group>
        <Row
          title="Title model"
          detail="Names new conversations in the background"
          value={
            settings.titleModel ? modelLabel(catalog, settings.titleModel) : "Same as first model"
          }
          trail={editable ? "choose" : undefined}
          onPress={editable ? () => setPicking("title") : undefined}
        />
        {catalog.hasClassifier ? (
          <Row
            title="Auto effort limit"
            detail="The highest effort Auto can pick"
            value={effortLabels[settings.autoEffortCeiling ?? defaultAutoEffortCeiling]}
            trail={editable ? "choose" : undefined}
            onPress={editable ? () => setPicking("ceiling") : undefined}
          />
        ) : null}
        <Row
          title="Models in the picker"
          value={`${catalog.models.filter((model) => model.enabled).length} of ${plural(catalog.models.length, "model")}`}
          trail="forward"
          onPress={() => router.push("/settings/model-list")}
        />
      </Group>
      <Sheet
        open={item !== undefined}
        title={modelLabel(catalog, openModel)}
        onClose={() => setOpenModel(null)}
      >
        <Group>
          <MoveRows
            index={chosen}
            count={order.length}
            onMove={(to) => {
              setOpenModel(null);
              void saveOrder(moved(order, chosen, to));
            }}
          />
          <Row
            title="Remove"
            icon="delete"
            tone="destructive"
            onPress={() => {
              setOpenModel(null);
              void saveOrder(order.filter((entry) => entry.id !== openModel));
            }}
          />
        </Group>
        {chosenModel && chosenModel.effortLevels.length > 0 ? (
          <>
            <SectionHeader title="Effort" />
            <Group>
              {[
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
              ))}
            </Group>
          </>
        ) : null}
      </Sheet>
      <Sheet
        open={account !== undefined}
        title={account?.name}
        onClose={() => setOpenAccount(null)}
      >
        {account && provider ? (
          <>
            {account.state === "signed-out" ? (
              <View style={sheet.pad}>
                <Banner
                  tone="warn"
                  icon="lock"
                  title="Signed out"
                  detail="Chef skips it until you sign in again."
                />
              </View>
            ) : null}
            <Usage account={account} now={now} />
            {editable ? (
              <>
                <View style={sheet.pad}>
                  <Field label="Name" value={name} onChangeText={setName} maxLength={64} />
                  {name.trim() && name.trim() !== account.name ? (
                    <Button
                      label="Save name"
                      size="sm"
                      busy={pending === "rename"}
                      onPress={() =>
                        void changeAccounts(
                          {
                            type: "update-provider-account",
                            agentAccountId,
                            accountId: account.id,
                            name: name.trim(),
                          },
                          "rename",
                        )
                      }
                    />
                  ) : null}
                </View>
                <Group>
                  <MoveRows
                    index={at}
                    count={accounts.length}
                    onMove={(to) => {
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
                  />
                  <Row
                    title={account.method === "api_key" ? "Enter a new key" : "Sign in again"}
                    icon="lock"
                    onPress={() => {
                      setOpenAccount(null);
                      setLogin({ kind: "sign-in", provider, account });
                    }}
                  />
                  <Row
                    title={account.state === "paused" ? "Resume" : "Pause"}
                    icon={account.state === "paused" ? "progress" : "stop-circle"}
                    onPress={() => {
                      setOpenAccount(null);
                      void changeAccounts(
                        {
                          type: "update-provider-account",
                          agentAccountId,
                          accountId: account.id,
                          paused: account.state !== "paused",
                        },
                        "pause",
                      );
                    }}
                  />
                  <Row
                    title="Remove account"
                    detail="Chef forgets it. The account itself isn’t affected."
                    icon="delete"
                    tone="destructive"
                    onPress={() => {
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
                </Group>
              </>
            ) : null}
          </>
        ) : null}
      </Sheet>
      <PickSheet<string | null>
        open={picking === "fallback" || picking === "title"}
        title={picking === "title" ? "Title model" : "Add a model"}
        search="Search models"
        value={picking === "title" ? settings.titleModel : undefined}
        options={[
          ...(picking === "title" ? [{ value: null, label: "Same as first model" }] : []),
          ...catalog.models
            .filter(
              (model) =>
                model.enabled &&
                (picking === "title" || !order.some((entry) => entry.id === model.id)),
            )
            .map((model) => ({
              value: model.id,
              label: model.name,
              detail: model.id,
              media: <ProviderLogo provider={providerIdOf(model.id)} />,
            })),
        ]}
        empty={catalog.error ?? "No models. Add an account first."}
        onClose={() => setPicking(null)}
        onPick={(id) => {
          const titles = picking === "title";
          setPicking(null);

          if (titles)
            void save({ type: "set-agent-account-title-model", agentAccountId, model: id });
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

const sheet = StyleSheet.create({ pad: { paddingHorizontal: 16, paddingBottom: 14, gap: 10 } });

const useStyles = themed((colors) =>
  StyleSheet.create({
    usage: { paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
    window: { gap: 5 },
    line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.active, overflow: "hidden" },
    fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    full: { backgroundColor: colors.warning },
  }),
);
