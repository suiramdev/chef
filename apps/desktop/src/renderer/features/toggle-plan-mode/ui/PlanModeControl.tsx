import { IconPlan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlan";
import { ComposerControl } from "@chef/ui/components/composer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";

export function PlanModeControl({
  value,
  onValueChange,
  disabled = false,
}: {
  value: boolean;
  onValueChange(next: boolean): void;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ComposerControl
            icon={<IconPlan />}
            aria-pressed={value}
            aria-label="Plan mode"
            disabled={disabled}
            onClick={() => onValueChange(!value)}
          >
            Plan
          </ComposerControl>
        }
      />
      <TooltipContent>
        {value
          ? "The agent explores read-only, then asks you to approve its plan"
          : "Review a plan before the agent changes anything"}
      </TooltipContent>
    </Tooltip>
  );
}
