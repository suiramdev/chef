import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import { Select, SelectContent, SelectItem, SelectValue } from "@chef/ui/components/select";
import { IconMonitor } from "@pixilui/icons/react/monitor";
import { IconServer } from "@pixilui/icons/react/server";
import type { ReactNode } from "react";

export function ServerOption({
  value,
  name,
  status,
  local = false,
  disabled = false,
}: {
  value: string;
  name: string;
  status: string;
  local?: boolean;
  disabled?: boolean;
}) {
  return (
    <SelectItem value={value} disabled={disabled}>
      {local ? <IconMonitor aria-hidden="true" /> : <IconServer aria-hidden="true" />}
      <span className="truncate">{name}</span>
      <span className="ml-auto pl-4 text-caption">{status}</span>
    </SelectItem>
  );
}

export function ServerSelectView({
  value,
  name,
  disabled,
  onValueChange,
  children,
}: {
  value: string;
  name: string | undefined;
  disabled: boolean;
  onValueChange(serverId: string): void;
  children: ReactNode;
}) {
  return (
    <Select
      items={name === undefined ? [] : [{ value, label: name }]}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null && next !== value) onValueChange(next);
      }}
    >
      <InlineSelectTrigger aria-label="Server">
        <SelectValue />
      </InlineSelectTrigger>
      <SelectContent align="center" alignItemWithTrigger={false} sideOffset={8}>
        {children}
      </SelectContent>
    </Select>
  );
}
