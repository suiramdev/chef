import {
  autoEffortLabel,
  effortLabels,
  visibleModels,
  type VisibleModel,
} from "@chef/client-runtime/agent-models";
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
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { SortableList } from "@chef/ui/components/sortable-list";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMore } from "@pixilui/icons/react/more";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { ModelSelector } from "../../../features/select-model";
import { desktop, userMessage } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { ProviderLogo } from "../../../shared/ui/provider-logo";
import { SettingsCard, SettingsSection } from "./SettingsLayout";

const DEFAULT = "default";
const AUTO = "auto";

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
    <SettingsSection
      title="Model order"
      description="New conversations start with the first model. The others are fallbacks, from top to bottom."
    >
      {order.length > 0 && current === -1 && firstBack && (
        <Alert className="mb-3">
          <AlertTitle>Everything is used up</AlertTitle>
          <AlertDescription>
            Conversations resume at {clockTime(firstBack.time, now)}, when {firstBack.account}{" "}
            resets.
          </AlertDescription>
        </Alert>
      )}
      <SettingsCard>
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
                  onEffort={(update) => void change(id, update)}
                  onUseFirst={() =>
                    void reorder([id, ...order.map((o) => o.id).filter((o) => o !== id)])
                  }
                  onRemove={() => void save(order.filter((o) => o.id !== id))}
                />
              );
            }}
          </SortableList>
        )}
        <div className="flex items-center gap-3 px-3 py-2">
          <ModelSelector
            value={null}
            exclude={order.map(({ id }) => id)}
            onValueChange={({ model: id }) => {
              if (id !== null) void save([...order, { id, effort: null, auto: false }]);
            }}
            placeholder={order.length === 0 ? "Choose a first model" : "Add fallback model"}
            disabled={order.length > modelFallbackLimit}
          />
          {order.length === 0 && (
            <span className="text-xs text-muted-foreground">
              Until you do, Chef picks a model you have access to.
            </span>
          )}
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}

function ModelRow({
  handle,
  position,
  item,
  name,
  model,
  provider,
  first,
  autoAvailable,
  inUse,
  dimmed,
  description,
  onEffort,
  onUseFirst,
  onRemove,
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
  onEffort(update: Pick<OrderedModel, "effort" | "auto">): void;
  onUseFirst(): void;
  onRemove(): void;
}) {
  const levels = model?.effortLevels ?? [];
  const auto = first && item.auto && autoAvailable;
  const effort = item.effort && levels.includes(item.effort) ? item.effort : null;
  const items: { value: string; label: string; disabled?: boolean }[] = [
    { value: DEFAULT, label: first ? "Default" : "Same effort" },
    ...(first
      ? [
          {
            value: AUTO,
            label: autoAvailable ? autoEffortLabel : `${autoEffortLabel} — link a classifier model`,
            disabled: !autoAvailable,
          },
        ]
      : []),
    ...levels.map((level) => ({ value: level, label: effortLabels[level] })),
  ];

  return (
    <div className="flex min-h-16 items-center gap-2.5 py-3 ps-2 pe-3">
      {handle}
      <span className="w-3 shrink-0 text-center text-xs text-muted-foreground tabular-nums">
        {position}
      </span>
      <div className={`flex min-w-0 flex-1 items-center gap-3 ${dimmed ? "opacity-60" : ""}`}>
        <ProviderLogo providerId={providerOf(item.id)} name={provider?.name ?? item.id} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-medium">
            <span className="truncate">{name}</span>
            {inUse && (
              <Badge variant="solid" color="accent">
                In use
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      {levels.length > 0 && (
        <Select
          items={items}
          value={auto ? AUTO : (effort ?? DEFAULT)}
          onValueChange={(value) =>
            onEffort({
              auto: value === AUTO,
              effort: levels.find((level) => level === value) ?? null,
            })
          }
        >
          <SelectTrigger aria-label={`Effort for ${name}`} className="w-32 shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((option) => (
              <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`More actions for ${name}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!first && (
            <DropdownMenuItem onClick={onUseFirst}>
              <IconArrowUp aria-hidden="true" />
              Use first
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onClick={onRemove}>
            <IconDelete aria-hidden="true" />
            Remove from order
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
