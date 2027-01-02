import path from "node:path";

import type { Database } from "@chef/database";
import {
  defaultSpeechSettings,
  type HuggingFaceModelId,
  type SpeechLanguage,
  type SpeechSettings,
} from "@chef/domain";
import {
  Heard,
  type FoundSpeechModel,
  type SpeechModelId,
  type SpeechModelKind,
  type SpeechStatus,
} from "@chef/protocol";
import { Schema } from "effect";

import type { SecretStore } from "../shared/secrets";
import { wavOf } from "./audio";
import { SpeechError } from "./errors";
import { HuggingFace } from "./hugging-face";
import { isHuggingFaceModel, nameOf, type HuggingFaceModel } from "./hugging-face-model";
import { LiveCalls } from "./live-calls";
import {
  listeningAids,
  speechCatalog,
  SpeechModels,
  type CatalogModel,
  type ModelFiles,
} from "./models";
import { PauseDetector } from "./pause-detector";
import { SpeechProcess } from "./speech-process";
import { serverModels, synthesize, transcribe, type SpeechServer } from "./speech-server";
import { WorkerSpoken, WorkerTried } from "./worker-messages";

const secretContext = "speech:api-key";
const forgottenMs = 60_000;

type Listening = {
  readonly engine: "local" | SpeechServer;
  readonly settings: SpeechSettings;
  readonly pauses: PauseDetector;
  turn: Promise<unknown>;
  forget: NodeJS.Timeout;
};

export interface SpeechOptions {
  readonly database: Pick<Database, "speechSettings" | "setSpeechSettings">;
  readonly secrets: Pick<SecretStore, "seal" | "open">;
  readonly dataDirectory: string;
  readonly catalog?: ReadonlyArray<CatalogModel>;
  readonly listeningAids?: ReadonlyArray<ModelFiles>;
  readonly worker?: string;
  readonly huggingFace?: string;
}

const languagesOf = ({
  language,
  spokenLanguages,
}: SpeechSettings): ReadonlyArray<SpeechLanguage> => (language ? [language] : spokenLanguages);

export class Speech {
  readonly calls: LiveCalls;
  private readonly huggingFace: HuggingFace;
  private readonly models: SpeechModels;
  private readonly ears: SpeechProcess;
  private readonly mouth: SpeechProcess;
  private readonly sessions = new Map<string, Promise<Listening>>();

  constructor(private readonly options: SpeechOptions) {
    const directory = path.join(options.dataDirectory, "speech-models");

    this.calls = new LiveCalls(options.dataDirectory);
    this.huggingFace = new HuggingFace(options.huggingFace);

    this.models = new SpeechModels(
      directory,
      options.catalog ?? speechCatalog,
      options.listeningAids ?? listeningAids,
      (model, signal) => this.tryModel(directory, model, signal),
      options.huggingFace,
    );

    this.ears = new SpeechProcess(directory, options.worker);
    this.mouth = new SpeechProcess(directory, options.worker);
  }

  async status(): Promise<SpeechStatus> {
    const { settings, sealedApiKey } = await this.options.database.speechSettings();

    const models = await this.models.status(languagesOf(settings));

    const chosen: ReadonlyArray<SpeechModelId> = [settings.listeningModel, settings.speakingModel];

    return {
      settings,
      hasApiKey: sealedApiKey !== null,
      ready:
        settings.engine === "local"
          ? chosen.every((id) => models.some((model) => model.id === id && model.state === "ready"))
          : settings.server.url !== "",
      models,
    };
  }

  async setSettings(settings: SpeechSettings, apiKey: string | null | undefined): Promise<void> {
    const url = settings.server.url.trim();

    if (url && (!URL.canParse(url) || !["http:", "https:"].includes(new URL(url).protocol)))
      throw new SpeechError("Enter an address that starts with https:// or http://.");

    const stored = await this.options.database.speechSettings();
    const moved = stored.settings.server.url !== "" && stored.settings.server.url !== url;
    const kept = moved ? null : stored.sealedApiKey;
    const entered = apiKey?.trim();

    await this.options.database.setSpeechSettings({
      settings: { ...settings, server: { ...settings.server, url } },
      sealedApiKey:
        apiKey === undefined
          ? kept
          : entered
            ? await this.options.secrets.seal(entered, secretContext)
            : null,
    });
  }

  async download(model: SpeechModelId): Promise<void> {
    const { settings } = await this.options.database.speechSettings();

    await this.models.start(model, languagesOf(settings));
  }

  searchModels(kind: SpeechModelKind, query: string): Promise<ReadonlyArray<FoundSpeechModel>> {
    return this.huggingFace.search(kind, query);
  }

  async addModel(kind: SpeechModelKind, id: HuggingFaceModelId): Promise<void> {
    await this.models.add(await this.huggingFace.model(kind, nameOf(id)));
    await this.download(id);
  }

  cancelDownload(model: SpeechModelId): void {
    this.models.cancel(model);
  }

  async removeModel(model: SpeechModelId): Promise<void> {
    this.ears.close();
    this.mouth.close();
    await this.models.remove(model);

    const stored = await this.options.database.speechSettings();
    const { settings } = stored;
    const { listeningModel, speakingModel } = defaultSpeechSettings;

    if (!isHuggingFaceModel(model)) return;

    if (settings.listeningModel === model)
      await this.options.database.setSpeechSettings({
        ...stored,
        settings: { ...settings, listeningModel },
      });
    else if (settings.speakingModel === model)
      await this.options.database.setSpeechSettings({
        ...stored,
        settings: { ...settings, speakingModel, voice: 0 },
      });
  }

  async serverModels(): Promise<ReadonlyArray<string>> {
    const { engine } = await this.engine();

    return engine === "local" ? [] : serverModels(engine);
  }

  async prepare(speaking: boolean): Promise<void> {
    const { settings, engine } = await this.engine();

    if (engine !== "local") return;
    const { listeningModel, speakingModel, language, spokenLanguages } = settings;

    await Promise.all([
      this.ears.run({
        type: "prepare-listening",
        model: listeningModel,
        language,
        spokenLanguages,
      }),
      speaking ? this.mouth.run({ type: "prepare-speaking", model: speakingModel }) : null,
    ]);
  }

  async listen(listeningId: string, audio: Buffer, finish: boolean): Promise<Heard> {
    const opening = this.sessions.get(listeningId) ?? this.open(listeningId);
    const session = await opening;

    session.forget.refresh();

    const heard = session.turn.then(() => this.hear(listeningId, session, audio, finish));

    session.turn = heard.catch(() => undefined);

    if (finish) this.end(listeningId, session);

    return heard;
  }

  stopListening(listeningId: string): void {
    const session = this.sessions.get(listeningId);

    if (!session) return;
    void session.then(
      (listening) => {
        this.end(listeningId, listening);

        if (listening.engine === "local")
          this.ears.run({ type: "stop-listening", listeningId }).catch(() => undefined);
      },
      () => undefined,
    );
  }

  async speak(text: string): Promise<Buffer> {
    const { settings, engine } = await this.engine();

    if (engine !== "local") return synthesize(engine, text);

    const spoken = await this.mouth
      .run({
        type: "speak",
        model: settings.speakingModel,
        text,
        language: settings.language,
        voice: settings.voice,
      })
      .then(Schema.decodeUnknownPromise(WorkerSpoken));

    return wavOf(Buffer.from(spoken.audio), spoken.sampleRate);
  }

  close(): void {
    this.calls.close();
    this.models.cancelAll();
    this.ears.close();
    this.mouth.close();
  }

  private async tryModel(
    directory: string,
    { id, kind }: HuggingFaceModel,
    signal: AbortSignal,
  ): Promise<typeof WorkerTried.Type> {
    const trial = new SpeechProcess(directory, this.options.worker);

    signal.addEventListener("abort", () => trial.close(), { once: true });

    return trial
      .run({ type: "try-model", kind, model: id })
      .then(Schema.decodeUnknownPromise(WorkerTried))
      .finally(() => trial.close());
  }

  private open(listeningId: string): Promise<Listening> {
    const session = this.engine().then(({ settings, engine }) => ({
      engine,
      settings,
      pauses: new PauseDetector(),
      turn: Promise.resolve(),
      forget: setTimeout(() => this.stopListening(listeningId), forgottenMs).unref(),
    }));

    this.sessions.set(listeningId, session);
    session.catch(() => this.sessions.delete(listeningId));

    return session;
  }

  private end(listeningId: string, session: Listening): void {
    clearTimeout(session.forget);
    this.sessions.delete(listeningId);
  }

  private async hear(
    listeningId: string,
    session: Listening,
    audio: Buffer,
    finish: boolean,
  ): Promise<Heard> {
    const { engine, settings, pauses } = session;

    if (engine === "local") {
      return this.ears
        .run({
          type: "listen",
          model: settings.listeningModel,
          listeningId,
          audio: new Uint8Array(audio),
          language: settings.language,
          spokenLanguages: settings.spokenLanguages,
          finish,
        })
        .then(Schema.decodeUnknownPromise(Heard));
    }

    const { speaking, spokenMs, utterance } = pauses.add(audio);
    const said = utterance ?? (finish ? pauses.finish() : null);

    if (!said) return { text: "", speaking, spokenMs, noise: false, ended: false };
    const text = await transcribe(engine, said);

    return { text, speaking: false, spokenMs: 0, noise: false, ended: text !== "" };
  }

  private async engine(): Promise<{
    settings: SpeechSettings;
    engine: "local" | SpeechServer;
  }> {
    const { settings, sealedApiKey } = await this.options.database.speechSettings();

    if (settings.engine === "local") {
      const chosen = [settings.listeningModel, settings.speakingModel];

      if (!(await this.models.ready(chosen, languagesOf(settings))))
        throw new SpeechError("Download the voice models in Settings › Voice first.");

      return { settings, engine: "local" };
    }

    if (!settings.server.url)
      throw new SpeechError("Enter the address of your speech server in Settings › Voice first.");

    return {
      settings,
      engine: {
        server: settings.server,
        language: settings.language,
        apiKey: sealedApiKey && (await this.options.secrets.open(sealedApiKey, secretContext)),
      },
    };
  }
}
