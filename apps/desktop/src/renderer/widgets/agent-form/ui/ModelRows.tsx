import { effortLabels } from "@chef/client-runtime/agent-models";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { useId } from "react";

import { ModelSelector, usePiAccountModels } from "../../../features/select-model";
import { SettingsRow } from "../../../shared/ui/settings-card";
import type { AgentEditor } from "../model/editor";

const DEFAULT = "default";

export function ModelRows({ editor }: { editor: AgentEditor }) {
  const id = useId();
  const { accountId, catalog } = usePiAccountModels();
  const { model, effort } = editor.value;

  const selected =
    model === null ? catalog.default.model : catalog.all.find((item) => item.id === model);

  const levels = selected?.effortLevels ?? [];
  const effortItems = [
    { value: DEFAULT, label: model === null ? "Default" : "Model default" },
    ...levels.map((level) => ({ value: level, label: effortLabels[level] })),
    ...(effort && !levels.includes(effort) ? [{ value: effort, label: effortLabels[effort] }] : []),
  ];

  return (
    <>
      <SettingsRow
        title={<span id={`${id}-model`}>Model</span>}
        description="Writes this agent’s replies."
      >
        <div className="flex w-64 max-w-1/2 shrink-0 justify-end">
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
        </div>
      </SettingsRow>
      {(levels.length > 0 || effort) && (
        <SettingsRow
          title={<span id={`${id}-effort`}>Effort</span>}
          description="Lower effort answers faster."
        >
          <Select
            items={effortItems}
            value={effort ?? DEFAULT}
            disabled={editor.disabled}
            onValueChange={(value) =>
              editor.change({
                effort: levels.find((level) => level === value) ?? null,
              })
            }
          >
            <SelectTrigger className="w-40 shrink-0" aria-labelledby={`${id}-effort`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {effortItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      )}
    </>
  );
}
