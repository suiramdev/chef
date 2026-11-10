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
  defaultAuto = false,
  autoAvailable = false,
  allowAuto = true,
  disabled = false,
}: {
  model: VisibleModel | undefined;
  value: ModelTraits;
  onValueChange(traits: ModelTraits): void;
  defaultEffort?: EffortLevel | null;
  // SAFETY: true when Default resolves to the account's Auto effort at run time; it only shows as Auto where Auto can actually apply.
  defaultAuto?: boolean;
  // SAFETY: Auto needs a classifier model; without one the entry shows disabled with a reason and any stored Auto selection reads as Default.
  autoAvailable?: boolean;
  // SAFETY: a surface that cannot apply Auto (e.g. Ask AI drafts, which store no effortAuto) sets this false to drop the entry entirely rather than show it disabled.
  allowAuto?: boolean;
  disabled?: boolean;
}) {
  if (!hasTraits(model)) return null;
  const levels = model.effortLevels;
  const fallback = defaultEffort && levels.includes(defaultEffort) ? defaultEffort : null;
  const auto = value.auto && autoAvailable;
  const fallbackAuto = defaultAuto && allowAuto && autoAvailable;
  const chosen = value.effort ?? fallback;
  const effort =
    auto || (value.effort === null && fallbackAuto)
      ? autoEffortLabel
      : chosen
        ? effortLabels[chosen]
        : "Default";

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
            {allowAuto && (
              <DropdownMenuRadioItem value="auto" closeOnClick disabled={!autoAvailable}>
                {autoAvailable ? (
                  autoEffortLabel
                ) : (
                  <span className="flex flex-col">
                    <span>{autoEffortLabel}</span>
                    <span className="text-xs text-muted-foreground">
                      Link a classifier model to enable
                    </span>
                  </span>
                )}
              </DropdownMenuRadioItem>
            )}
            <DropdownMenuRadioItem value="default" closeOnClick>
              {fallbackAuto
                ? `Default (${autoEffortLabel})`
                : fallback
                  ? `Default (${effortLabels[fallback]})`
                  : "Default"}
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
