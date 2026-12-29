import { visibleModels, type VisibleModel } from "@chef/client-runtime/agent-models";
import {
  clockTime,
  describeRoute,
  fallbacksOf,
  modelOrder,
  providerOf,
  routeOf,
  type OrderedModel,
} from "@chef/client-runtime/model-accounts";
import {
  modelFallbackLimit,
  type AgentAccountProvider,
  type AgentAccountSettings,
} from "@chef/domain";
import { SortableList } from "@chef/ui/components/sortable-list";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { ModelSelector } from "../../../features/select-model";
import { desktop, userMessage } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { ModelOrderView, ModelRowView } from "./ModelOrderView";

export function ModelOrder({
  settings,
  providers,
}: {
  settings: AgentAccountSettings;
  providers: ReadonlyArray<AgentAccountProvider>;
}) {
  const { agentAccountId } = settings;
  const catalog = useEnvironmentStore((state) => state.accountModels[agentAccountId]?.models);
  const now = useMinuteClock();
  const fallbacks = fallbacksOf(settings);
  const models = visibleModels(catalog, settings.models);
  const order = modelOrder(settings);
  const routes = order.map(({ id }) => routeOf(id, providers, fallbacks));
  const reachable = fallbacks.switchModels ? routes : routes.slice(0, 1);
  const current = reachable.findIndex(({ usable }) => usable);
  const firstBack = reachable
    .flatMap(({ backAt }) => backAt ?? [])
    .toSorted((left, right) => left.time - right.time)[0];

  const model = (id: string) => models.find((item) => item.id === id);
  const nameOf = (id: string) => model(id)?.name ?? id.slice(id.indexOf("/") + 1);

  async function save(next: ReadonlyArray<OrderedModel>): Promise<void> {
    const [first, ...rest] = next;
    const effort = first && model(first.id)?.effortLevels.length === 0 ? null : first?.effort;

    try {
      await desktop.request({
        type: "set-agent-account-fallbacks",
        agentAccountId,
        fallbacks: {
          ...fallbacks,
          models: rest.map((item) => ({ model: item.id, effort: item.effort })),
        },
      });

      await desktop.request({
        type: "set-agent-account-default",
        agentAccountId,
        model: first?.id ?? null,
        effort: first?.auto ? null : (effort ?? null),
        effortAuto: first?.auto ?? false,
      });
    } catch (cause) {
      toast.error(`Couldn't save the model order. ${userMessage(cause)}`);
    }
  }

  const change = (id: string, update: Partial<OrderedModel>) =>
    save(order.map((item) => (item.id === id ? { ...item, ...update } : item)));

  const reorder = (ids: ReadonlyArray<string>) =>
    save(ids.flatMap((id) => order.find((item) => item.id === id) ?? []));

  return (
    <ModelOrderView
      resumesAt={
        order.length > 0 && current === -1 && firstBack ? clockTime(firstBack.time, now) : undefined
      }
      resumingAccount={firstBack?.account}
      empty={order.length === 0}
      selector={
        <ModelSelector
          value={null}
          exclude={order.map(({ id }) => id)}
          onValueChange={({ model: id }) => {
            if (id !== null) void save([...order, { id, effort: null, auto: false }]);
          }}
          placeholder={order.length === 0 ? "Choose a first model" : "Add fallback model"}
          disabled={order.length > modelFallbackLimit}
        />
      }
    >
      {order.length > 0 && (
        <SortableList
          aria-label="Model order"
          ids={order.map(({ id }) => id)}
          itemLabel={nameOf}
          onReorder={reorder}
        >
          {(id, handle, index) => {
            const item = order.find((candidate) => candidate.id === id);
            const position = order.findIndex((candidate) => candidate.id === id);
            const route = routes[position];

            if (!item || !route) return null;
            const skipped = !fallbacks.switchModels && position > 0;

            return (
              <ModelRow
                handle={handle}
                position={index + 1}
                item={item}
                name={nameOf(id)}
                model={model(id)}
                provider={route.provider}
                first={position === 0}
                autoAvailable={catalog?.hasClassifier ?? false}
                inUse={position === current}
                dimmed={skipped || !route.usable}
                description={
                  skipped
                    ? "Not used while switching models is off"
                    : describeRoute(route, position === current, now)
                }
                onEffort={(effort, auto) => void change(id, { effort, auto })}
                onUseFirst={() =>
                  void reorder([id, ...order.map((o) => o.id).filter((o) => o !== id)])
                }
                onRemove={() => void save(order.filter((o) => o.id !== id))}
              />
            );
          }}
        </SortableList>
      )}
    </ModelOrderView>
  );
}

function ModelRow({
  item,
  model,
  provider,
  first,
  autoAvailable,
  ...row
}: {
  handle: ReactNode;
  position: number;
  item: OrderedModel;
  name: string;
  model: VisibleModel | undefined;
  provider: AgentAccountProvider | undefined;
  first: boolean;
  autoAvailable: boolean;
  inUse: boolean;
  dimmed: boolean;
  description: string;
  onEffort(effort: OrderedModel["effort"], auto: boolean): void;
  onUseFirst(): void;
  onRemove(): void;
}) {
  const levels = model?.effortLevels ?? [];
  const auto = first && item.auto && autoAvailable;
  const effort = item.effort && levels.includes(item.effort) ? item.effort : null;

  return (
    <ModelRowView
      providerId={providerOf(item.id)}
      providerName={provider?.name ?? item.id}
      levels={levels}
      effort={effort}
      auto={auto}
      first={first}
      autoAvailable={autoAvailable}
      {...row}
    />
  );
}
