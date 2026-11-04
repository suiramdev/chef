import { IconBrain } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBrain";
import type { EffortLevel } from "@chef/domain";
import { ComposerControl } from "@chef/ui/components/composer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";

import { effortLabels, type VisibleModel } from "../../../entities/agent-model";
import type { ModelTraits } from "../model/selection";

export function hasTraits(model: VisibleModel | undefined): model is VisibleModel {
  return model !== undefined && model.effortLevels.length > 0;
}

export function TraitsControl({
  model,
  value,
  onValueChange,
  defaultEffort = null,
  disabled = false,
}: {
  model: VisibleModel | undefined;
  value: ModelTraits;
  onValueChange(traits: ModelTraits): void;
  defaultEffort?: EffortLevel | null;
  disabled?: boolean;
}) {
  if (!hasTraits(model)) return null;
  const levels = model.effortLevels;
  const fallback = defaultEffort && levels.includes(defaultEffort) ? defaultEffort : null;
  const chosen = value.effort ?? fallback;
  const effort = chosen ? effortLabels[chosen] : "Default";

  return (
    <DropdownMenu>
      <ComposerControl
        render={<DropdownMenuTrigger />}
        icon={<IconBrain />}
        chevron
        disabled={disabled}
        aria-label={`Model options: ${effort} effort`}
      >
        {effort}
      </ComposerControl>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Effort</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value.effort ?? "default"}
            onValueChange={(next: EffortLevel | "default") =>
              onValueChange({ effort: next === "default" ? null : next })
            }
          >
            <DropdownMenuRadioItem value="default" closeOnClick>
              {fallback ? `Default (${effortLabels[fallback]})` : "Default"}
            </DropdownMenuRadioItem>
            {levels.map((level) => (
              <DropdownMenuRadioItem key={level} value={level} closeOnClick>
                {effortLabels[level]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
