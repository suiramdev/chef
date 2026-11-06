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

import { autoEffortLabel, effortLabels, type VisibleModel } from "../../../entities/agent-model";
import type { ModelTraits } from "../model/selection";

export function hasTraits(model: VisibleModel | undefined): model is VisibleModel {
  return model !== undefined && model.effortLevels.length > 0;
}

type EffortChoice = EffortLevel | "default" | "auto";

export function TraitsControl({
  model,
  value,
  onValueChange,
  defaultEffort = null,
  autoAvailable = false,
  disabled = false,
}: {
  model: VisibleModel | undefined;
  value: ModelTraits;
  onValueChange(traits: ModelTraits): void;
  defaultEffort?: EffortLevel | null;
  // SAFETY: Auto is only offered when a system one-model is configured; without one the entry is hidden and any stored Auto selection reads as Default.
  autoAvailable?: boolean;
  disabled?: boolean;
}) {
  if (!hasTraits(model)) return null;
  const levels = model.effortLevels;
  const fallback = defaultEffort && levels.includes(defaultEffort) ? defaultEffort : null;
  const auto = value.auto && autoAvailable;
  const chosen = value.effort ?? fallback;
  const effort = auto ? autoEffortLabel : chosen ? effortLabels[chosen] : "Default";
  const selected: EffortChoice = auto ? "auto" : (value.effort ?? "default");

  const change = (next: EffortChoice) =>
    onValueChange({
      auto: next === "auto",
      effort: next === "auto" || next === "default" ? null : next,
    });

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
            value={selected}
            onValueChange={(next: EffortChoice) => change(next)}
          >
            {autoAvailable && (
              <DropdownMenuRadioItem value="auto" closeOnClick>
                {autoEffortLabel}
              </DropdownMenuRadioItem>
            )}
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
