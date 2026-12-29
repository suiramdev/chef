import { useId } from "react";

import { ModelSelector, usePiAccountModels } from "../../../features/select-model";
import type { AgentEditor } from "../model/editor";
import { EffortRowView, ModelRowView } from "./ModelRowsView";

export function ModelRows({ editor }: { editor: AgentEditor }) {
  const id = useId();
  const { accountId, catalog } = usePiAccountModels();
  const { model, effort } = editor.value;

  const selected =
    model === null ? catalog.default.model : catalog.all.find((item) => item.id === model);

  const levels = selected?.effortLevels ?? [];

  return (
    <>
      <ModelRowView id={`${id}-model`}>
        <ModelSelector
          value={accountId ? { agentAccountId: accountId, model } : null}
          onValueChange={(choice, next) =>
            editor.change({
              model: choice.model,
              effort: effort && next?.effortLevels.includes(effort) ? effort : null,
            })
          }
          placeholder="Pi account unavailable"
          disabled={editor.disabled || accountId === null}
          triggerProps={{ "aria-labelledby": `${id}-model` }}
        />
      </ModelRowView>
      {(levels.length > 0 || effort) && (
        <EffortRowView
          value={effort}
          levels={levels}
          defaultLabel={model === null ? "Default" : "Model default"}
          disabled={editor.disabled}
          onValueChange={(next) => editor.change({ effort: next })}
        />
      )}
    </>
  );
}
