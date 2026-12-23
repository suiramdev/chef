import type { EffortLevel } from "@chef/domain";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { ModelPickerAction } from "@chef/ui/components/model-picker";
import { IconForward } from "@pixilui/icons/react/forward";

import { autoEffortLabel, effortLabels, type VisibleModel } from "../../../entities/agent-model";
import type { ModelTraits } from "../model/selection";

export interface ReasoningDefaults {
  effort: EffortLevel | null;
  auto: boolean;
}

type Stop = EffortLevel | "default" | "auto";

export function effortLabel(
  model: VisibleModel | undefined,
  traits: ModelTraits,
  defaults: ReasoningDefaults,
  autoAvailable: boolean,
): string | undefined {
  if (!model || model.effortLevels.length === 0) return undefined;
  if (traits.auto && autoAvailable) return autoEffortLabel;
  if (traits.effort) return effortLabels[traits.effort];
  if (defaults.auto && autoAvailable) return autoEffortLabel;
  if (defaults.effort && model.effortLevels.includes(defaults.effort)) {
    return effortLabels[defaults.effort];
  }

  return "Default";
}

interface EffortChoice {
  model: VisibleModel;
  value: ModelTraits;
  defaults: ReasoningDefaults;
  autoAvailable: boolean;
  allowAuto: boolean;
}

export function effortStops({ model, value, autoAvailable }: EffortChoice): {
  stops: Stop[];
  index: number;
} {
  const stops: Stop[] = [
    "default",
    ...(autoAvailable ? ["auto" as const] : []),
    ...model.effortLevels,
  ];

  const current: Stop = value.auto && autoAvailable ? "auto" : (value.effort ?? "default");

  return { stops, index: Math.max(0, stops.indexOf(current)) };
}

export function effortTraits(stop: Stop): ModelTraits {
  return {
    auto: stop === "auto",
    effort: stop === "auto" || stop === "default" ? null : stop,
  };
}

export function EffortOption({
  onValueChange,
  ...choice
}: EffortChoice & { onValueChange(traits: ModelTraits): void }) {
  const { model, value, defaults, autoAvailable, allowAuto } = choice;
  const { stops, index } = effortStops(choice);
  const inherited = effortLabel(model, { effort: null, auto: false }, defaults, autoAvailable);
  const labels = {
    ...effortLabels,
    auto: autoEffortLabel,
    default: inherited === "Default" ? "Default" : `Default (${inherited})`,
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<ModelPickerAction />}>
        <span className="flex-1">Effort</span>
        <span className="text-muted-foreground">
          {effortLabel(model, value, defaults, autoAvailable)}
        </span>
        <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="inline-end" align="start" aria-label="Effort">
        <DropdownMenuRadioGroup
          value={stops[index]}
          onValueChange={(next) => {
            const stop = stops.find((item) => item === next);

            if (stop) onValueChange(effortTraits(stop));
          }}
        >
          {stops.map((stop) => (
            <DropdownMenuRadioItem key={stop} value={stop} closeOnClick>
              {labels[stop]}
            </DropdownMenuRadioItem>
          ))}
          {allowAuto && !autoAvailable && (
            <DropdownMenuRadioItem value="auto" disabled>
              {autoEffortLabel} — link a classifier model
            </DropdownMenuRadioItem>
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
