import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@chef/ui/components/combobox";
import { Field, FieldDescription, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Progress } from "@chef/ui/components/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useState, type ReactNode } from "react";

import {
  SettingsCard,
  SettingsChoice,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "./SettingsLayout";

const engines = [
  { value: "local", label: "This computer" },
  { value: "server", label: "Speech server" },
] as const;

type Engine = (typeof engines)[number]["value"];

const conversations = [
  { value: "speech", label: "Same as dictation" },
  { value: "live", label: "GPT Live" },
] as const;

type Conversation = (typeof conversations)[number]["value"];

const runsOn = (engine: Engine, conversation: Conversation) => {
  const dictation = conversation === "live";

  if (engine === "local")
    return dictation
      ? "What you dictate stays on this computer. It works offline."
      : "Your voice stays on this computer. It works offline.";

  return dictation
    ? "What you dictate goes to the server you choose."
    : "Your voice and the agent's answers go to the server you choose.";
};

export function VoiceSettingsView({
  engine,
  conversation = "speech",
  saving = false,
  language,
  error,
  children,
  onEngineChange,
  onConversationChange,
}: {
  engine?: Engine;
  conversation?: Conversation;
  saving?: boolean;
  language?: ReactNode;
  error?: string;
  children?: ReactNode;
  onEngineChange?(engine: Engine): void;
  onConversationChange?(conversation: Conversation): void;
}) {
  return (
    <SettingsPage
      eyebrow="Agents"
      title="Voice"
      description="Dictate a message, or talk with an agent and hear its answers."
    >
      {engine && (
        <>
          <SettingsSection
            title="Speech"
            description="What turns your voice into text, and answers into a voice. Chef doesn't keep recordings."
          >
            <SettingsCard>
              <SettingsRow title="Runs on" description={runsOn(engine, conversation)}>
                <SettingsChoice
                  label="Runs on"
                  value={engine}
                  options={engines}
                  onChoose={(next) => {
                    if (!saving && next !== engine) onEngineChange?.(next);
                  }}
                />
              </SettingsRow>
              <SettingsRow
                title="Conversations"
                description={
                  conversation === "live"
                    ? "Talk naturally, even while the agent works. Your voice goes to OpenAI, on your ChatGPT plan. Needs the Codex command line tool, signed in."
                    : "Chef sends the agent what you said, then reads its answers aloud."
                }
              >
                <SettingsChoice
                  label="Conversations"
                  value={conversation}
                  options={conversations}
                  onChoose={(next) => {
                    if (!saving && next !== conversation) onConversationChange?.(next);
                  }}
                />
              </SettingsRow>
              <SettingsRow
                title="Language"
                description="Choose yours if Chef mistakes it for another one."
              >
                {language}
              </SettingsRow>
            </SettingsCard>
          </SettingsSection>
          {children}
        </>
      )}
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
    </SettingsPage>
  );
}

export function VoiceOptionView({ value, children }: { value: string; children: string }) {
  return <SelectItem value={value}>{children}</SelectItem>;
}

export function VoiceChoiceView({
  label,
  value,
  chosen,
  disabled,
  children,
  onChoose,
}: {
  label: string;
  value: string;
  chosen: string;
  disabled: boolean;
  children: ReactNode;
  onChoose(value: string): void;
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null && next !== value) onChoose(next);
      }}
    >
      <SelectTrigger className="w-48 shrink-0" aria-label={label}>
        <SelectValue>{chosen}</SelectValue>
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

export function SpeechModelsView({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsSection title={title} description={description} action={action}>
      <SettingsCard>{children}</SettingsCard>
    </SettingsSection>
  );
}

export function SpeechModelView({
  name,
  summary,
  details,
  languages,
  warning,
  problem,
  added = false,
  state,
  percent,
  chosen,
  disabled,
  onChoose,
  onDownload,
  onCancel,
  onRemove,
}: {
  name: string;
  summary: string;
  details: string;
  languages: string;
  warning?: string;
  problem?: string;
  added?: boolean;
  state: "missing" | "downloading" | "checking" | "ready";
  percent: number;
  chosen: boolean;
  disabled: boolean;
  onChoose(): void;
  onDownload(): void;
  onCancel(): void;
  onRemove(): void;
}) {
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="flex flex-wrap items-center gap-2 text-body weight-semibold break-all">
            {name}
            {chosen && <Badge variant="secondary">Selected</Badge>}
          </p>
          <p className="mt-0.5 text-body text-pretty text-muted-foreground">{summary}</p>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {languages ? (
              <Tooltip>
                <TooltipTrigger render={<span tabIndex={0} />}>{details}</TooltipTrigger>
                <TooltipContent>{languages}</TooltipContent>
              </Tooltip>
            ) : (
              details
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {(state === "ready" || (added && state === "missing")) && (
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              aria-label={`Remove ${name}`}
              onClick={onRemove}
            >
              Remove
            </Button>
          )}
          {state === "ready" && !chosen && (
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              aria-label={`Use ${name}`}
              onClick={onChoose}
            >
              Use
            </Button>
          )}
          {state === "missing" && (
            <Button size="sm" aria-label={`Download ${name}`} onClick={onDownload}>
              Download
            </Button>
          )}
          {(state === "downloading" || state === "checking") && (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Cancel the download of ${name}`}
              onClick={onCancel}
            >
              Cancel
            </Button>
          )}
        </div>
      </div>
      {(state === "downloading" || state === "checking") && (
        <Progress
          value={state === "checking" ? null : percent}
          aria-label={state === "checking" ? `Checking ${name}` : `Downloading ${name}`}
        />
      )}
      {warning && <p className="text-body">{warning}</p>}
      {problem && (
        <p role="alert" className="text-body text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

export function SpokenLanguagesView({
  languages,
  chosen,
  disabled,
  nameOf,
  onChange,
}: {
  languages: ReadonlyArray<string>;
  chosen: ReadonlyArray<string>;
  disabled: boolean;
  nameOf(language: string): string;
  onChange(languages: ReadonlyArray<string>): void;
}) {
  return (
    <SettingsRow
      title="Languages you speak"
      description="TinyASR recognizes only these, and downloads files for each. Fewer languages mean fewer mistakes."
    >
      <Combobox
        multiple
        items={languages}
        itemToStringLabel={nameOf}
        value={[...chosen]}
        disabled={disabled}
        onValueChange={(next: string[]) => {
          if (next.length > 0) onChange(next);
        }}
      >
        <ComboboxTrigger
          render={<Button variant="outline" className="w-48 shrink-0" />}
          aria-label={`Languages you speak: ${chosen.map(nameOf).join(", ")}`}
        >
          <span className="min-w-0 flex-1 truncate text-left">{chosen.map(nameOf).join(", ")}</span>
        </ComboboxTrigger>
        <ComboboxContent>
          <ComboboxInput
            showTrigger={false}
            placeholder="Search languages"
            aria-label="Search languages"
          />
          <ComboboxEmpty>No languages match.</ComboboxEmpty>
          <ComboboxList>
            {(language: string) => (
              <ComboboxItem key={language} value={language}>
                {nameOf(language)}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </SettingsRow>
  );
}

type SpeechServerForm = {
  url: string;
  transcriptionModel: string;
  speechModel: string;
  voice: string;
};

export function SpeechServerView({
  id,
  url,
  transcriptionModel,
  speechModel,
  voice,
  models,
  hasApiKey,
  saving,
  onSave,
  onRemoveKey,
}: SpeechServerForm & {
  id: string;
  models?: ReactNode;
  hasApiKey: boolean;
  saving: boolean;
  onSave(entered: SpeechServerForm & { apiKey: string | undefined }): Promise<boolean>;
  onRemoveKey(): void;
}) {
  const [entered, setEntered] = useState({ url, transcriptionModel, speechModel, voice });
  const [apiKey, setApiKey] = useState("");

  const field = (
    name: keyof SpeechServerForm,
    label: string,
    placeholder: string,
    listed = false,
  ) => (
    <Field>
      <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${name}`}
        value={entered[name]}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        list={listed ? `${id}-models` : undefined}
        required
        onChange={(event) => {
          const { value } = event.target;

          setEntered((current) => ({ ...current, [name]: value }));
        }}
      />
    </Field>
  );

  return (
    <SettingsSection
      title="Speech server"
      description="Any server with OpenAI's audio API: OpenAI, or one you host, such as Speaches or LocalAI."
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave({ ...entered, apiKey: apiKey.trim() ? apiKey : undefined }).then((saved) => {
            if (saved) setApiKey("");
          });
        }}
      >
        {field("url", "Address", "https://api.openai.com/v1")}
        <Field>
          <FieldLabel htmlFor={`${id}-key`}>API key</FieldLabel>
          <Input
            id={`${id}-key`}
            type="password"
            value={apiKey}
            placeholder={hasApiKey ? "Saved. Enter a new one to replace it." : "Optional"}
            autoComplete="off"
            onChange={(event) => setApiKey(event.target.value)}
          />
          <FieldDescription>
            Chef encrypts it. If you change the address, enter the key again.
          </FieldDescription>
        </Field>
        {field("transcriptionModel", "Model that listens", "gpt-4o-mini-transcribe", true)}
        {field("speechModel", "Model that speaks", "gpt-4o-mini-tts", true)}
        <datalist id={`${id}-models`}>{models}</datalist>
        {field("voice", "Voice", "alloy")}
        <div className="flex justify-end gap-2">
          {hasApiKey && (
            <Button type="button" variant="ghost" disabled={saving} onClick={onRemoveKey}>
              Remove key
            </Button>
          )}
          <Button type="submit" disabled={saving}>
            Save
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

export function ServerModelView({ name }: { name: string }) {
  return <option value={name} />;
}
