import { providerDefault, visibleModels } from "@chef/client-runtime/agent-models";
import {
  defaultAutoEffortCeiling,
  effortLevelOrder,
  type AgentAccountModels,
  type AgentAccountSettings,
  type EffortLevel,
} from "@chef/domain";
import { useId } from "react";
import { toast } from "sonner";

import { ModelSelector } from "../../../features/select-model";
import { desktop, userMessage } from "../../../shared/api";
import { ModelExtrasView } from "./ModelExtrasView";

export function ModelExtras({
  settings,
  catalog,
}: {
  settings: AgentAccountSettings;
  catalog: AgentAccountModels | undefined;
}) {
  const id = useId();
  const { agentAccountId } = settings;
  const models = visibleModels(catalog, settings.models);
  const first = providerDefault(catalog, settings, models);
  const levels = first.model?.effortLevels ?? [];
  const ceilings: ReadonlyArray<EffortLevel> = (
    levels.length > 0 ? levels : effortLevelOrder
  ).filter((level) => level !== "off" && level !== "minimal");

  const configured = settings.autoEffortCeiling ?? defaultAutoEffortCeiling;
  const ceiling = ceilings.includes(configured) ? configured : (ceilings.at(-1) ?? configured);
  const shown = models.filter((model) => model.enabled).length;
  const favorites = models.filter((model) => model.favorite).length;

  const save = (command: Parameters<typeof desktop.request>[0]) =>
    void desktop
      .request(command)
      .catch((cause: unknown) => toast.error(`Couldn't save the change. ${userMessage(cause)}`));

  return (
    <ModelExtrasView
      titleId={`${id}-title`}
      titleModel={
        <ModelSelector
          value={{ agentAccountId, model: settings.titleModel }}
          onValueChange={({ model }) => {
            if (model !== settings.titleModel)
              save({ type: "set-agent-account-title-model", agentAccountId, model });
          }}
          defaultOption={{ label: "Same as first model", name: first.model?.name }}
          placeholder="Select model"
          triggerProps={{
            id: `${id}-title-model`,
            "aria-labelledby": `${id}-title ${id}-title-model`,
          }}
        />
      }
      explorationId={`${id}-exploration`}
      explorationModel={
        <ModelSelector
          value={{ agentAccountId, model: settings.explorationModel ?? null }}
          onValueChange={({ model }) => {
            if (model !== (settings.explorationModel ?? null))
              save({ type: "set-agent-account-exploration-model", agentAccountId, model });
          }}
          defaultOption={{ label: "Same as the agent" }}
          placeholder="Select model"
          triggerProps={{
            id: `${id}-exploration-model`,
            "aria-labelledby": `${id}-exploration ${id}-exploration-model`,
          }}
        />
      }
      ceilings={ceilings}
      ceiling={catalog?.hasClassifier ? ceiling : null}
      loading={catalog === undefined}
      models={models.length}
      shown={shown}
      favorites={favorites}
      onCeilingChange={(next) =>
        save({ type: "set-agent-account-auto-effort-ceiling", agentAccountId, ceiling: next })
      }
    />
  );
}
