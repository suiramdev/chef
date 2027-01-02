import { effortLabels } from "@chef/client-runtime/agent-models";
import type { EffortLevel } from "@chef/domain";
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
import { IconSendTo } from "@pixilui/icons/react/send-to";
import type { ReactNode } from "react";

import { SettingsPage, SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

const DEFAULT = "default";

export function RephraseSettingsView({ children }: { children: ReactNode }) {
  return (
    <SettingsPage
      eyebrow="Agents"
      title="Rephrase"
      description="Rewrite a prompt with AI before you send it, using its mentions and attached images as context."
    >
      {children}
    </SettingsPage>
  );
}

export function RephraseFormView({
  id,
  enabled,
  automatic,
  includeImages,
  modelSelector,
  levels,
  effort,
  instructions,
  instructionsLimit,
  saving,
  error,
  onEnabledChange,
  onAutomaticChange,
  onIncludeImagesChange,
  onEffortChange,
  onInstructionsChange,
  onInstructionsFocus,
  onInstructionsBlur,
}: {
  id: string;
  enabled: boolean;
  automatic: boolean;
  includeImages: boolean;
  modelSelector: ReactNode;
  levels: ReadonlyArray<EffortLevel>;
  effort: EffortLevel | null;
  instructions: string;
  instructionsLimit: number;
  saving: boolean;
  error: string | undefined;
  onEnabledChange(enabled: boolean): void;
  onAutomaticChange(automatic: boolean): void;
  onIncludeImagesChange(includeImages: boolean): void;
  onEffortChange(effort: EffortLevel | null): void;
  onInstructionsChange(instructions: string): void;
  onInstructionsFocus(): void;
  onInstructionsBlur(): void;
}) {
  const items = [
    { value: DEFAULT, label: "Default" },
    ...levels.map((level) => ({ value: level, label: effortLabels[level] })),
  ];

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
              checked={enabled}
              disabled={saving}
              onCheckedChange={(enabled) => onEnabledChange(enabled)}
            />
          </SettingsRow>
          <SettingsRow
            icon={<IconSendTo />}
            title="Rephrase when you send"
            description="Rewrites each message when you press Send, then sends the new version. Press Esc while it works to keep your own words."
          >
            <Switch
              aria-label="Rephrase when you send"
              checked={automatic}
              disabled={saving || !enabled}
              onCheckedChange={(automatic) => onAutomaticChange(automatic)}
            />
          </SettingsRow>
          <SettingsRow
            icon={<IconAddImage />}
            title="Include attached images"
            description="Sends screenshots and other images with the prompt so the rewrite can refer to what they show."
          >
            <Switch
              aria-label="Include attached images"
              checked={includeImages}
              disabled={saving || !enabled}
              onCheckedChange={(includeImages) => onIncludeImagesChange(includeImages)}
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
            <div className="flex w-64 max-w-1/2 shrink-0 justify-end">{modelSelector}</div>
          </SettingsRow>
          {levels.length > 0 && (
            <SettingsRow title="Effort" description="Lower effort answers faster.">
              <Select
                items={items}
                value={effort ?? DEFAULT}
                disabled={saving || !enabled}
                onValueChange={(next) =>
                  onEffortChange(levels.find((level) => level === next) ?? null)
                }
              >
                <SelectTrigger id={`${id}-effort`} className="w-64 shrink-0" aria-label="Effort">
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
          maxLength={instructionsLimit}
          readOnly={saving}
          disabled={!enabled}
          placeholder="e.g. Always write the prompt in English and end with acceptance criteria."
          onFocus={onInstructionsFocus}
          onChange={(event) => onInstructionsChange(event.target.value)}
          onBlur={onInstructionsBlur}
        />
      </SettingsSection>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
