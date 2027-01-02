import { rephraseInstructionsLimit, type RephraseSettings as Settings } from "@chef/domain";
import { useEffect, useId, useRef, useState } from "react";

import { ModelSelector, useAccountModels } from "../../../features/select-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { RephraseFormView, RephraseSettingsView } from "./RephraseSettingsView";

export function RephraseSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return (
    <RephraseSettingsView>
      <RephraseForm settings={view.snapshot.rephraseSettings} />
    </RephraseSettingsView>
  );
}

function RephraseForm({ settings }: { settings: Settings }) {
  const id = useId();
  const { view } = useDesktopState();
  const { loadAccountModels } = useEnvironmentStore();
  const account = view.status === "ready" ? view.snapshot.agentAccounts[0] : undefined;
  const catalog = useAccountModels(account?.id ?? null);
  const [instructions, setInstructions] = useState(settings.instructions);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // SAFETY: every snapshot re-checks a stale model list; an unchanged account keeps its identity, so the snapshot itself is the trigger.
  useEffect(() => {
    if (account) loadAccountModels(account.id);
  }, [view, account, loadAccountModels]);

  useEffect(() => {
    if (!editing) setInstructions(settings.instructions);
  }, [settings.instructions, editing]);

  async function persist(patch: Partial<Settings>) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(undefined);

    try {
      await desktop.request({ type: "set-rephrase-settings", settings: { ...settings, ...patch } });
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const selectedModel =
    settings.model === null
      ? catalog.default.model
      : catalog.all.find((model) => model.id === settings.model);

  const levels = selectedModel?.effortLevels ?? [];

  return (
    <RephraseFormView
      id={id}
      enabled={settings.enabled}
      automatic={settings.automatic}
      includeImages={settings.includeImages}
      modelSelector={
        <ModelSelector
          value={account ? { agentAccountId: account.id, model: settings.model } : null}
          onValueChange={({ model }, next) => {
            if (model !== settings.model)
              void persist({
                model,
                effort:
                  settings.effort && next?.effortLevels.includes(settings.effort)
                    ? settings.effort
                    : null,
              });
          }}
          placeholder="Pi account unavailable"
          disabled={saving || !settings.enabled || !account}
          triggerProps={{
            id: `${id}-model`,
            "aria-labelledby": `${id}-model-label ${id}-model`,
          }}
        />
      }
      levels={levels}
      effort={settings.effort && levels.includes(settings.effort) ? settings.effort : null}
      instructions={instructions}
      instructionsLimit={rephraseInstructionsLimit}
      saving={saving}
      error={error}
      onEnabledChange={(enabled) => void persist({ enabled })}
      onAutomaticChange={(automatic) => void persist({ automatic })}
      onIncludeImagesChange={(includeImages) => void persist({ includeImages })}
      onEffortChange={(effort) => {
        if (effort !== settings.effort) void persist({ effort });
      }}
      onInstructionsChange={setInstructions}
      onInstructionsFocus={() => setEditing(true)}
      onInstructionsBlur={() => {
        setEditing(false);

        if (instructions !== settings.instructions) void persist({ instructions });
      }}
    />
  );
}
