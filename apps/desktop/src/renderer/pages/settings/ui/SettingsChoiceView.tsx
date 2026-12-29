import { ToggleGroup, ToggleGroupItem } from "@chef/ui/components/toggle-group";
import type { ReactNode } from "react";

export function SettingsChoiceOption({
  value,
  icon,
  children,
}: {
  value: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ToggleGroupItem value={value}>
      {icon}
      {children}
    </ToggleGroupItem>
  );
}

export function SettingsChoiceView({
  label,
  value,
  onChoose,
  children,
}: {
  label: string;
  value: string | undefined;
  onChoose(value: string | undefined): void;
  children: ReactNode;
}) {
  return (
    <ToggleGroup
      variant="outline"
      size="sm"
      aria-label={label}
      className="shrink-0"
      value={value === undefined ? [] : [value]}
      onValueChange={([chosen]) => onChoose(chosen)}
    >
      {children}
    </ToggleGroup>
  );
}
