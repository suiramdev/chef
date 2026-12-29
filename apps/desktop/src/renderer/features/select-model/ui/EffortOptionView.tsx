import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { ModelPickerAction } from "@chef/ui/components/model-picker";
import { IconForward } from "@pixilui/icons/react/forward";
import type { ReactNode } from "react";

export function EffortOptionView({
  label,
  value,
  onValueChange,
  children,
}: {
  label?: string;
  value?: string;
  onValueChange(value: string): void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<ModelPickerAction />}>
        <span className="flex-1">Effort</span>
        <span className="text-muted-foreground">{label}</span>
        <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="inline-end" align="start" aria-label="Effort">
        <DropdownMenuRadioGroup value={value} onValueChange={onValueChange}>
          {children}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
