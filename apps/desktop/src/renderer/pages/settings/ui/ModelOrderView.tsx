import { autoEffortLabel, effortLabels } from "@chef/client-runtime/agent-models";
import type { EffortLevel } from "@chef/domain";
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
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMore } from "@pixilui/icons/react/more";
import type { ReactNode } from "react";

import { ProviderLogo } from "../../../shared/ui/provider-logo";
import { SettingsCard, SettingsSection } from "./SettingsLayout";

const DEFAULT = "default";
const AUTO = "auto";

export function ModelOrderView({
  resumesAt,
  resumingAccount,
  empty,
  selector,
  children,
}: {
  resumesAt?: string;
  resumingAccount?: string;
  empty: boolean;
  selector: ReactNode;
  children?: ReactNode;
}) {
  return (
    <SettingsSection
      title="Model order"
      description="New conversations start with the first model. The others are fallbacks, from top to bottom."
    >
      {resumesAt !== undefined && (
        <Alert className="mb-3">
          <AlertTitle>Everything is used up</AlertTitle>
          <AlertDescription>
            Conversations resume at {resumesAt}, when {resumingAccount} resets.
          </AlertDescription>
        </Alert>
      )}
      <SettingsCard>
        {children}
        <div className="flex items-center gap-3 px-3 py-2">
          {selector}
          {empty && (
            <span className="text-caption text-muted-foreground">
              Until you do, Chef picks a model you have access to.
            </span>
          )}
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}

export function ModelRowView({
  handle,
  position,
  name,
  providerId,
  providerName,
  levels,
  effort,
  auto,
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
  name: string;
  providerId: string;
  providerName: string;
  levels: ReadonlyArray<EffortLevel>;
  effort: EffortLevel | null;
  auto: boolean;
  first: boolean;
  autoAvailable: boolean;
  inUse: boolean;
  dimmed: boolean;
  description: string;
  onEffort(effort: EffortLevel | null, auto: boolean): void;
  onUseFirst(): void;
  onRemove(): void;
}) {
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
      <span className="w-3 shrink-0 text-center text-caption text-muted-foreground tabular-nums">
        {position}
      </span>
      <div className={`flex min-w-0 flex-1 items-center gap-3 ${dimmed ? "opacity-60" : ""}`}>
        <ProviderLogo providerId={providerId} name={providerName} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-body weight-semibold">
            <span className="truncate">{name}</span>
            {inUse && (
              <Badge variant="solid" color="accent">
                In use
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-caption text-muted-foreground">{description}</p>
        </div>
      </div>
      {levels.length > 0 && (
        <Select
          items={items}
          value={auto ? AUTO : (effort ?? DEFAULT)}
          onValueChange={(value) =>
            onEffort(levels.find((level) => level === value) ?? null, value === AUTO)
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
        <WithTooltip label={`More actions for ${name}`}>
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
        </WithTooltip>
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
