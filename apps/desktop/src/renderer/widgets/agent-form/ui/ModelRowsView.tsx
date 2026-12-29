import { effortLabels } from "@chef/client-runtime/agent-models";
import type { EffortLevel } from "@chef/domain";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { useId, type ReactNode } from "react";

import { SettingsRow } from "../../../shared/ui/settings-card";

const DEFAULT = "default";

export function ModelRowView({ id, children }: { id: string; children: ReactNode }) {
  return (
    <SettingsRow title={<span id={id}>Model</span>} description="Writes this agent’s replies.">
      <div className="flex w-64 max-w-1/2 shrink-0 justify-end">{children}</div>
    </SettingsRow>
  );
}

export function EffortRowView({
  value,
  levels,
  defaultLabel,
  disabled = false,
  onValueChange,
}: {
  value: EffortLevel | null;
  levels: ReadonlyArray<EffortLevel>;
  defaultLabel: string;
  disabled?: boolean;
  onValueChange(value: EffortLevel | null): void;
}) {
  const id = useId();
  const items = [
    { value: DEFAULT, label: defaultLabel },
    ...levels.map((level) => ({ value: level, label: effortLabels[level] })),
    ...(value && !levels.includes(value) ? [{ value, label: effortLabels[value] }] : []),
  ];

  return (
    <SettingsRow
      title={<span id={`${id}-effort`}>Effort</span>}
      description="Lower effort answers faster."
    >
      <Select
        items={items}
        value={value ?? DEFAULT}
        disabled={disabled}
        onValueChange={(next) => onValueChange(levels.find((level) => level === next) ?? null)}
      >
        <SelectTrigger className="w-40 shrink-0" aria-labelledby={`${id}-effort`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingsRow>
  );
}
