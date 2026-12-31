import type { ChosenModel } from "@chef/domain";

import { ModelSelector } from "../../../features/select-model";

export function ModelChoice({
  label,
  model,
  disabled,
  onChoose,
}: {
  label: string;
  model?: ChosenModel;
  disabled: boolean;
  onChoose(model: ChosenModel): void;
}) {
  return (
    <ModelSelector
      value={model ? { agentAccountId: model.agentAccountId, model: model.model } : null}
      traits={{ effort: model?.effort ?? null, auto: false }}
      allowAuto={false}
      onValueChange={(choice, _model, { effort }) =>
        onChoose({ agentAccountId: choice.agentAccountId, model: choice.model, effort })
      }
      placeholder="No model provider"
      disabled={disabled || !model}
      triggerProps={{ "aria-label": label }}
    />
  );
}
