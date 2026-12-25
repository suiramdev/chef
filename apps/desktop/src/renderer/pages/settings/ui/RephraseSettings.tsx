import { effortLabels } from "@chef/client-runtime/agent-models";
import { rephraseInstructionsLimit, type RephraseSettings as Settings } from "@chef/domain";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Switch } from "@chef/ui/components/switch";
import { Textarea } from "@chef/ui/components/textarea";
import { IconAddImage } from "@pixilui/icons/react/add-image";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { useEffect, useId, useRef, useState } from "react";

import { ModelSelector, useAccountModels } from "../../../features/select-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { SettingsPage, SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

const DEFAULT = "default";

export function RephraseSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return (
    <SettingsPage
      eyebrow="Agents"
      title="Rephrase"
      description="Rewrite a prompt with AI before you send it, using its mentions and attached images as context."
    >
      <RephraseForm settings={view.snapshot.rephraseSettings} />
    </SettingsPage>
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
  const effortItems = [
    { value: DEFAULT, label: "Default" },
    ...levels.map((level) => ({ value: level, label: effortLabels[level] })),
  ];

  function select(
    label: string,
    name: string,
    items: ReadonlyArray<{ value: string; label: string }>,
    value: string,
    onValueChange: (value: string | null) => void,
  ) {
    return (
      <Select
        items={items}
        value={value}
        disabled={saving || !settings.enabled}
        onValueChange={onValueChange}
      >
        <SelectTrigger id={`${id}-${name}`} className="w-64 shrink-0" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  return (
    <>
      <SettingsSection title="Composer" description="How Rephrase shows up while you write.">
        <SettingsCard>
          <SettingsRow
            icon={<IconEnhance />}
            title="Rephrase prompts"
            description="Shows the Rephrase button and the /rephrase action in the composer."
          >
            <Switch
              aria-label="Rephrase prompts"
              checked={settings.enabled}
              disabled={saving}
              onCheckedChange={(enabled) => void persist({ enabled })}
            />
          </SettingsRow>
          <SettingsRow
            icon={<IconAddImage />}
            title="Include attached images"
            description="Sends screenshots and other images with the prompt so the rewrite can refer to what they show."
          >
            <Switch
              aria-label="Include attached images"
              checked={settings.includeImages}
              disabled={saving || !settings.enabled}
              onCheckedChange={(includeImages) => void persist({ includeImages })}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title="Model"
        description="A fast model keeps rephrasing quick. Default follows Pi's default model."
      >
        <SettingsCard>
          <SettingsRow
            title={<span id={`${id}-model-label`}>Model</span>}
            description="The model that rewrites prompts."
          >
            <div className="flex w-64 max-w-1/2 shrink-0 justify-end">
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
            </div>
          </SettingsRow>
          {levels.length > 0 && (
            <SettingsRow title="Effort" description="Lower effort answers faster.">
              {select(
                "Effort",
                "effort",
                effortItems,
                settings.effort && levels.includes(settings.effort) ? settings.effort : DEFAULT,
                (value) => {
                  const effort = levels.find((level) => level === value) ?? null;

                  if (effort !== settings.effort) void persist({ effort });
                },
              )}
            </SettingsRow>
          )}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title="Instructions"
        description="Added to every rephrase, for example a tone, a language or a structure to follow."
      >
        <label htmlFor={`${id}-instructions`} className="sr-only">
          Custom instructions
        </label>
        <Textarea
          id={`${id}-instructions`}
          value={instructions}
          maxLength={rephraseInstructionsLimit}
          readOnly={saving}
          disabled={!settings.enabled}
          placeholder="e.g. Always write the prompt in English and end with acceptance criteria."
          onFocus={() => setEditing(true)}
          onChange={(event) => setInstructions(event.target.value)}
          onBlur={() => {
            setEditing(false);

            if (instructions !== settings.instructions) void persist({ instructions });
          }}
        />
      </SettingsSection>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
