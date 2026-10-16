import { IconShield } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShield";
import type { ApprovalMode } from "@chef/domain";
import { ComposerControl } from "@chef/ui/components/composer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";

const labels: Record<ApprovalMode, string> = { ask: "Ask", auto: "Auto" };

export function ApprovalModeControl({
  value,
  onValueChange,
  disabled = false,
}: {
  value: ApprovalMode;
  onValueChange(next: ApprovalMode): void;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu>
      <ComposerControl
        render={<DropdownMenuTrigger />}
        icon={<IconShield />}
        chevron
        disabled={disabled}
        aria-label={`Approval mode: ${labels[value]}`}
      >
        {labels[value]}
      </ComposerControl>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-48">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next: ApprovalMode) => onValueChange(next)}
        >
          <DropdownMenuRadioItem value="ask" closeOnClick>
            Ask before actions
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="auto" closeOnClick>
            Auto-approve actions
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
