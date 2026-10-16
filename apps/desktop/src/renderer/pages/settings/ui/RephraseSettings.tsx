import { IconImages1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImages1";
import { IconMagicWand } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagicWand";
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
import { useEffect, useId, useRef, useState } from "react";

import { effortLabels } from "../../../entities/agent-model";
import { useAccountModels } from "../../../features/select-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

const CONVERSATION = "conversation";
const DEFAULT = "default";

export function RephraseSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return (
    <SettingsPage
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
  const accounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const account = accounts.find((item) => item.id === settings.agentAccountId);
  const catalog = useAccountModels(account?.id ?? null);
  const [instructions, setInstructions] = useState(settings.instructions);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (account) loadAccountModels(account.id);
  }, [account, loadAccountModels]);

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

  const accountItems = [
    { value: CONVERSATION, label: "Same as the conversation" },
    ...accounts
      .filter((item) => item.enabled || item.id === settings.agentAccountId)
      .map((item) => ({ value: item.id, label: item.name })),
    ...(settings.agentAccountId && !account
      ? [{ value: settings.agentAccountId, label: "Removed account" }]
      : []),
  ];

  const models = catalog.all.filter((model) => model.enabled || model.id === settings.model);
  const modelItems = [
    {
      value: DEFAULT,
      label: catalog.default.model ? `Default (${catalog.default.model.name})` : "Default",
    },
    ...models.map((model) => ({ value: model.id, label: model.name })),
    ...(settings.model && !models.some((model) => model.id === settings.model)
      ? [{ value: settings.model, label: settings.model }]
      : []),
  ];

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
        <div className={settingsCard}>
          <SettingsRow
            icon={<IconMagicWand />}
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
            icon={<IconImages1 />}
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
        </div>
      </SettingsSection>
      <SettingsSection
        title="Model"
        description="A fast model keeps rephrasing quick. Defaults follow the provider's default model."
      >
        <div className={settingsCard}>
          <SettingsRow title="Provider" description="The account that rewrites prompts.">
            {select(
              "Provider",
              "account",
              accountItems,
              settings.agentAccountId ?? CONVERSATION,
              (value) => {
                const agentAccountId = value === null || value === CONVERSATION ? null : value;

                if (agentAccountId !== settings.agentAccountId)
                  void persist({ agentAccountId, model: null, effort: null });
              },
            )}
          </SettingsRow>
          {account && (
            <SettingsRow title="Model" description={`Models enabled for ${account.name}.`}>
              {select("Model", "model", modelItems, settings.model ?? DEFAULT, (value) => {
                const model = value === null || value === DEFAULT ? null : value;
                const next = catalog.all.find(
                  (item) => item.id === (model ?? catalog.default.model?.id),
                );

                if (model !== settings.model)
                  void persist({
                    model,
                    effort:
                      settings.effort && next?.effortLevels.includes(settings.effort)
                        ? settings.effort
                        : null,
                  });
              })}
            </SettingsRow>
          )}
          {account && levels.length > 0 && (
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
        </div>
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
