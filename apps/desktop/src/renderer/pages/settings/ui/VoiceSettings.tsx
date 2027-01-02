import { formatByteSize } from "@chef/client-runtime/format-bytes";
import {
  ListeningModelId,
  SpeakingModelId,
  SpeechLanguage,
  type HuggingFaceModelId,
  type SpeechSettings,
} from "@chef/domain";
import type { SpeechModel, SpeechModelKind, SpeechStatus } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import { Schema } from "effect";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { AddSpeechModelDialog } from "./AddSpeechModelDialog";
import { SettingsRow } from "./SettingsLayout";
import {
  ServerModelView,
  SpeechModelsView,
  SpeechModelView,
  SpeechServerView,
  SpokenLanguagesView,
  VoiceChoiceView,
  VoiceOptionView,
  VoiceSettingsView,
} from "./VoiceSettingsView";

const automatic = "automatic";
const refreshMs = 700;
const languageNames = new Intl.DisplayNames("en", { type: "language" });

const languages = [
  { value: automatic, label: "Automatic" },
  ...SpeechLanguage.literals
    .map((value) => ({ value, label: languageNames.of(value) ?? value }))
    .toSorted((a, b) => a.label.localeCompare(b.label)),
];

const voiceLabel = (voice: number) => `Voice ${voice + 1}`;

const languageOptions = languages.map(({ value, label }) => (
  <VoiceOptionView key={value} value={value}>
    {label}
  </VoiceOptionView>
));

const nameOf = (language: SpeechLanguage) => languageNames.of(language) ?? language;

const isListeningModel = Schema.is(ListeningModelId);
const isSpeakingModel = Schema.is(SpeakingModelId);

function choiceOf({ id, kind }: SpeechModel): Partial<SpeechSettings> {
  if (kind === "listening" && isListeningModel(id)) return { listeningModel: id };
  if (kind === "speaking" && isSpeakingModel(id)) return { speakingModel: id, voice: 0 };

  return {};
}

const isBusy = ({ state }: SpeechModel) => state === "downloading" || state === "checking";

function detailsOf({ state, received, size, languages }: SpeechModel): string {
  if (state === "checking") return "Checking that it runs on this computer";

  if (state === "downloading") return `${formatByteSize(received)} of ${formatByteSize(size)}`;
  const count = languages.length;

  return count === 0
    ? formatByteSize(size)
    : `${count} ${count === 1 ? "language" : "languages"} · ${formatByteSize(size)}`;
}

export function VoiceSettings() {
  const id = useId();
  const [status, setStatus] = useState<SpeechStatus>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [serverModels, setServerModels] = useState<ReadonlyArray<string>>([]);
  const [adding, setAdding] = useState<SpeechModelKind>();
  const newest = useRef(0);

  const run = useCallback((request: () => Promise<SpeechStatus>) => {
    newest.current += 1;

    const own = newest.current;

    return request().then(
      (next) => {
        if (own === newest.current) {
          setStatus(next);
          setError(undefined);
        }

        return true;
      },
      (cause: unknown) => {
        if (own === newest.current) setError(userMessage(cause));

        return false;
      },
    );
  }, []);

  useEffect(() => {
    void run(desktop.speechStatus);
  }, [run]);

  const downloading = status?.models.some(isBusy);

  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(() => void run(desktop.speechStatus), refreshMs);

    return () => clearInterval(timer);
  }, [downloading, run]);

  const serverUrl = status?.settings.engine === "server" ? status.settings.server.url : "";
  const hasApiKey = status?.hasApiKey;

  useEffect(() => {
    if (!serverUrl) return;
    let current = true;

    desktop.speechServerModels().then(
      (names) => {
        if (current) setServerModels(names);
      },
      () => {
        if (current) setServerModels([]);
      },
    );

    return () => {
      current = false;
    };
  }, [serverUrl, hasApiKey]);

  const save = async (patch: Partial<SpeechSettings>, apiKey?: string | null) => {
    if (!status) return false;
    setSaving(true);

    const saved = await run(() =>
      desktop.setSpeechSettings({ ...status.settings, ...patch }, apiKey),
    );

    setSaving(false);

    return saved;
  };

  if (!status) return <VoiceSettingsView error={error} />;

  const { settings, models } = status;

  const { language } = settings;
  const chosenIds: ReadonlyArray<string> = [settings.listeningModel, settings.speakingModel];
  const speaker = models.find(({ id }) => id === settings.speakingModel);
  const modelsThat = (kind: SpeechModel["kind"]) =>
    models
      .filter((model) => model.kind === kind)
      .map((model) => {
        const chosen = chosenIds.includes(model.id);
        const unknown =
          chosen &&
          language !== null &&
          model.languages.length > 0 &&
          !model.languages.includes(language);

        return (
          <SpeechModelView
            key={model.id}
            name={model.name}
            summary={model.summary}
            details={detailsOf(model)}
            languages={model.languages.map(nameOf).join(", ")}
            warning={
              unknown
                ? `${model.name} doesn't know ${nameOf(language)}. Choose another model.`
                : undefined
            }
            problem={model.problem ?? undefined}
            added={model.added}
            state={model.state}
            percent={Math.floor((model.received / model.size) * 100)}
            chosen={chosen}
            disabled={saving}
            onChoose={() => void save(choiceOf(model))}
            onDownload={() => void run(() => desktop.downloadSpeechModel(model.id))}
            onCancel={() => void run(() => desktop.cancelSpeechDownload(model.id))}
            onRemove={() => void run(() => desktop.removeSpeechModel(model.id))}
          />
        );
      });

  const addButton = (kind: SpeechModelKind) => (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Add a ${kind} model from Hugging Face`}
      onClick={() => setAdding(kind)}
    >
      Add from Hugging Face
    </Button>
  );

  const add = async (kind: SpeechModelKind, model: HuggingFaceModelId) => {
    newest.current += 1;

    setStatus(await desktop.addSpeechModel(kind, model));
  };

  const tiny = models.find(({ id }) => id === "tinyasr");

  return (
    <VoiceSettingsView
      error={error}
      engine={settings.engine}
      conversation={settings.conversation}
      saving={saving}
      onEngineChange={(engine) => void save({ engine })}
      onConversationChange={(conversation) => void save({ conversation })}
      language={
        <VoiceChoiceView
          label="Language"
          value={settings.language ?? automatic}
          chosen={(settings.language && languageNames.of(settings.language)) ?? "Automatic"}
          disabled={saving}
          onChoose={(next) =>
            void save({
              language: SpeechLanguage.literals.find((language) => language === next) ?? null,
            })
          }
        >
          {languageOptions}
        </VoiceChoiceView>
      }
    >
      {settings.engine === "local" ? (
        <>
          <SpeechModelsView
            title="Listening"
            description="The model that turns your voice into text. You need one, and one that speaks."
            action={addButton("listening")}
          >
            {tiny && settings.listeningModel === tiny.id && language === null && (
              <SpokenLanguagesView
                languages={tiny.languages.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b)))}
                chosen={settings.spokenLanguages}
                disabled={saving}
                nameOf={(code) => languageNames.of(code) ?? code}
                onChange={(next) =>
                  void save({
                    spokenLanguages: SpeechLanguage.literals.filter((code) => next.includes(code)),
                  })
                }
              />
            )}
            {modelsThat("listening")}
          </SpeechModelsView>
          <SpeechModelsView
            title="Speaking"
            description="The model that reads the agent's answers to you."
            action={addButton("speaking")}
          >
            {modelsThat("speaking")}
            {speaker && speaker.voices > 1 && (
              <SettingsRow title="Voice" description={`${speaker.name} has several voices.`}>
                <VoiceChoiceView
                  label="Voice"
                  value={String(settings.voice)}
                  chosen={voiceLabel(settings.voice)}
                  disabled={saving}
                  onChoose={(next) => void save({ voice: Number(next) })}
                >
                  {Array.from({ length: speaker.voices }, (_, voice) => (
                    <VoiceOptionView key={voice} value={String(voice)}>
                      {voiceLabel(voice)}
                    </VoiceOptionView>
                  ))}
                </VoiceChoiceView>
              </SettingsRow>
            )}
          </SpeechModelsView>
          {adding && (
            <AddSpeechModelDialog
              kind={adding}
              added={models.map(({ id }) => id)}
              onAdd={(model) => add(adding, model)}
              onClose={() => setAdding(undefined)}
            />
          )}
        </>
      ) : (
        <SpeechServerView
          id={id}
          url={settings.server.url}
          transcriptionModel={settings.server.transcriptionModel}
          speechModel={settings.server.speechModel}
          voice={settings.server.voice}
          models={serverModels.map((name) => (
            <ServerModelView key={name} name={name} />
          ))}
          hasApiKey={status.hasApiKey}
          saving={saving}
          onSave={({ apiKey, ...server }) => save({ server }, apiKey)}
          onRemoveKey={() => void save({}, null)}
        />
      )}
    </VoiceSettingsView>
  );
}
