import type { EffortLevel } from "@chef/domain";
import { Slider } from "@chef/ui/components/slider";
import { Switch } from "@chef/ui/components/switch";
import { useId } from "react";

import { autoEffortLabel, effortLabels, type VisibleModel } from "../../../entities/agent-model";
import type { ModelTraits } from "../model/selection";

export interface ReasoningDefaults {
  effort: EffortLevel | null;
  // SAFETY: true when Default resolves to the account's Auto effort at run time; it only shows as Auto where Auto can actually apply.
  auto: boolean;
}

type Stop = EffortLevel | "default";

export function reasoningLabel(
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

export function ReasoningPane({
  name,
  icon,
  model,
  value,
  defaults,
  autoAvailable,
  allowAuto,
  disabled = false,
  onValueChange,
}: {
  name: string;
  icon?: React.ReactNode;
  model: VisibleModel | undefined;
  value: ModelTraits;
  defaults: ReasoningDefaults;
  // SAFETY: Auto needs a classifier model; without one the switch shows disabled with a reason and any stored Auto selection reads as Default.
  autoAvailable: boolean;
  // SAFETY: a surface that cannot apply Auto (e.g. Ask AI drafts, which store no effortAuto) sets this false to drop the switch entirely rather than show it disabled.
  allowAuto: boolean;
  disabled?: boolean;
  onValueChange(traits: ModelTraits): void;
}) {
  const id = useId();
  const levels = model?.effortLevels ?? [];
  const fallback = defaults.effort && levels.includes(defaults.effort) ? defaults.effort : null;
  const auto = value.auto && autoAvailable;
  const stops: Stop[] = ["default", ...levels];
  const index = Math.max(0, stops.indexOf(value.effort ?? "default"));
  const stopLabel = (stop: Stop) =>
    stop !== "default"
      ? effortLabels[stop]
      : defaults.auto && allowAuto && autoAvailable
        ? `Default (${autoEffortLabel})`
        : fallback
          ? `Default (${effortLabels[fallback]})`
          : "Default";

  const current = auto ? autoEffortLabel : stopLabel(stops[index]!);

  return (
    <div className="flex flex-col text-sm">
      <div className="flex flex-col gap-1 border-b border-border/70 p-3">
        <div className="flex min-w-0 items-center gap-2 font-medium text-popover-foreground">
          {icon ? (
            <span aria-hidden="true" className="inline-flex shrink-0 [&_svg]:size-4">
              {icon}
            </span>
          ) : null}
          <span className="truncate">{name}</span>
        </div>
        {model?.description ? (
          <p className="text-xs text-muted-foreground">{model.description}</p>
        ) : null}
      </div>
      {levels.length === 0 ? (
        <p className="p-3 text-xs text-muted-foreground">
          This model has no reasoning levels to choose from.
        </p>
      ) : (
        <div className="flex flex-col gap-3 p-3">
          <div className="flex items-center justify-between gap-2">
            <span id={`${id}-label`} className="text-muted-foreground">
              Reasoning
            </span>
            <span className="font-medium text-popover-foreground">{current}</span>
          </div>
          <Slider
            size="lg"
            aria-labelledby={`${id}-label`}
            min={0}
            max={stops.length - 1}
            step={1}
            value={[index]}
            disabled={disabled || auto}
            getAriaValueText={(_formatted, next) => stopLabel(stops[next] ?? "default")}
            onValueChange={(next) => {
              const stop = stops[Array.isArray(next) ? next[0]! : next] ?? "default";
              onValueChange({ auto: false, effort: stop === "default" ? null : stop });
            }}
          />
          <div aria-hidden="true" className="flex justify-between text-xs text-muted-foreground">
            <span>Default</span>
            <span>{effortLabels[levels.at(-1)!]}</span>
          </div>
          {allowAuto ? (
            <div className="flex items-center justify-between gap-3">
              <span className="flex flex-col">
                <span id={`${id}-auto`} className="text-popover-foreground">
                  {autoEffortLabel}
                </span>
                <span id={`${id}-auto-hint`} className="text-xs text-muted-foreground">
                  {autoAvailable
                    ? "Chef picks the level per message"
                    : "Link a classifier model to enable"}
                </span>
              </span>
              <Switch
                aria-labelledby={`${id}-auto`}
                aria-describedby={`${id}-auto-hint`}
                checked={auto}
                disabled={disabled || !autoAvailable}
                onCheckedChange={(checked) =>
                  onValueChange({ auto: checked, effort: checked ? null : value.effort })
                }
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
