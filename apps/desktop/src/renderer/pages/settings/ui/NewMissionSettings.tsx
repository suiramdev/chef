import {
  noMissionDefaults,
  threadApprovalMode,
  type Project,
  type ProjectMissionDefaults,
  type ThreadSettings,
} from "@chef/domain";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

import {
  ModelSelector,
  useAccountModels,
  usePiAccountModels,
  useProjectModel,
} from "../../../features/select-model";
import { desktop, userMessage } from "../../../shared/api";
import { NewMissionSettingsView } from "./NewMissionSettingsView";

export function NewMissionSettings({
  project,
  threadSettings,
}: {
  project: Project;
  threadSettings: ThreadSettings;
}) {
  const id = useId();
  const defaults = project.missionDefaults ?? noMissionDefaults;
  const saved = defaults.model;
  const { accountId, catalog: usual } = usePiAccountModels();
  const catalog = useAccountModels(saved?.agentAccountId ?? null);
  const state = useProjectModel(saved);
  const model = catalog.all.find((item) => item.id === saved?.model);
  const levels = state?.status === "ready" ? (model?.effortLevels ?? []) : [];
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function save(change: Partial<ProjectMissionDefaults>) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);

    try {
      await desktop.request({
        type: "set-project-mission-defaults",
        projectId: project.id,
        defaults: { ...defaults, ...change },
      });
    } catch (cause) {
      toast.error(`Couldn't change the new missions of ${project.name}`, {
        description: userMessage(cause),
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <NewMissionSettingsView
      modelId={`${id}-model`}
      model={
        <ModelSelector
          value={
            saved
              ? { agentAccountId: saved.agentAccountId, model: saved.model }
              : accountId
                ? { agentAccountId: accountId, model: null }
                : null
          }
          defaultOption={{ label: "Use default", name: usual.default.model?.name }}
          onValueChange={(choice, next) => {
            const keepsEffort =
              saved?.effort != null && next?.effortLevels.includes(saved.effort) === true;

            void save({
              model:
                choice.model === null
                  ? null
                  : {
                      agentAccountId: choice.agentAccountId,
                      model: choice.model,
                      effort: keepsEffort ? saved.effort : null,
                      effortAuto:
                        saved?.effortAuto === true && (next?.effortLevels.length ?? 0) > 0,
                    },
            });
          }}
          placeholder="No available provider"
          disabled={saving || (accountId === null && saved === null)}
          triggerProps={{
            id: `${id}-model-trigger`,
            "aria-labelledby": `${id}-model ${id}-model-trigger`,
          }}
        />
      }
      modelProblem={
        state?.status === "unavailable"
          ? `${state.name} isn't available, so new missions use the default. Connect its provider or choose another model.`
          : undefined
      }
      effort={saved?.effortAuto ? "auto" : (saved?.effort ?? null)}
      efforts={
        levels.length > 0 ? [...(catalog.hasClassifier ? ["auto" as const] : []), ...levels] : []
      }
      effortHint={
        saved === null
          ? "Choose a model first."
          : state?.status === "ready" && levels.length === 0
            ? "This model has no effort levels."
            : "Lower effort answers faster."
      }
      approvalMode={defaults.approvalMode}
      generalApprovalMode={threadApprovalMode(threadSettings)}
      place={defaults.mode}
      disabled={saving}
      onEffortChange={(effort) => {
        if (!saved) return;

        void save({
          model: {
            ...saved,
            effort: effort === "auto" ? null : effort,
            effortAuto: effort === "auto",
          },
        });
      }}
      onApprovalModeChange={(approvalMode) => void save({ approvalMode })}
      onPlaceChange={(mode) => void save({ mode })}
    />
  );
}
