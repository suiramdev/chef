import { IconBrain } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBrain";
import { IconLightning } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLightning";
import type { EffortLevel } from "@chef/domain";
import { ComposerControl } from "@chef/ui/components/composer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";

import { effortLabels, type VisibleModel } from "../../../entities/agent-model";
import type { ModelTraits } from "../model/selection";

export function hasTraits(model: VisibleModel | undefined): model is VisibleModel {
  return model !== undefined && (model.effortLevels.length > 0 || model.fastMode);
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
  const label =
    levels.length > 0
      ? `${effort}${model.fastMode && value.fastMode ? " · Fast" : ""}`
      : value.fastMode
        ? "Fast"
        : "Normal";

  const description = [
    ...(levels.length > 0 ? [`${effort} effort`] : []),
    ...(model.fastMode ? [`Fast mode ${value.fastMode ? "on" : "off"}`] : []),
  ].join(", ");

  return (
    <DropdownMenu>
      <ComposerControl
        render={<DropdownMenuTrigger />}
        icon={levels.length > 0 ? <IconBrain /> : <IconLightning />}
        chevron
        disabled={disabled}
        aria-label={`Model options: ${description}`}
      >
        {label}
      </ComposerControl>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-48">
        {levels.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Effort</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={value.effort ?? "default"}
              onValueChange={(next: EffortLevel | "default") =>
                onValueChange({ ...value, effort: next === "default" ? null : next })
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
        )}
        {levels.length > 0 && model.fastMode && <DropdownMenuSeparator />}
        {model.fastMode && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Fast mode</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={value.fastMode ? "on" : "off"}
              onValueChange={(next: "on" | "off") =>
                onValueChange({ ...value, fastMode: next === "on" })
              }
            >
              <DropdownMenuRadioItem value="on" closeOnClick>
                On
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="off" closeOnClick>
                Off
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
