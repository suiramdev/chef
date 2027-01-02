import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { SpeechLanguage } from "@chef/domain";
import type { SpeechModel, SpeechModelId } from "@chef/protocol";
import { log } from "evlog";

import { hasErrorCode } from "../shared/errors";
import { SpeechError } from "./errors";
import {
  decodeManifest,
  directoryOf,
  huggingFaceDirectory,
  isHuggingFaceModel,
  manifestName,
  nameOf,
  type HuggingFaceModel,
  type ModelFile,
} from "./hugging-face-model";
import { tinyAids, tinyLanguages, tinyPacks } from "./tiny-packs";

export type ModelFiles = {
  readonly directory: string;
  readonly source: string;
  readonly files: ReadonlyArray<ModelFile>;
};

export type CatalogModel = ModelFiles &
  Pick<SpeechModel, "id" | "kind" | "name" | "summary" | "languages" | "voices"> & {
    readonly parts?: (languages: ReadonlyArray<SpeechLanguage>) => ReadonlyArray<ModelFiles>;
    readonly added?: HuggingFaceModel;
  };

export type ModelTrial = (
  model: HuggingFaceModel,
  signal: AbortSignal,
) => Promise<{ readonly voices: number }>;

const huggingFace = "https://huggingface.co/csukuangfj2";

const voiceDetector = {
  directory: "silero-vad",
  source: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models",
  files: [
    {
      name: "silero_vad.onnx",
      size: 643854,
      sha256: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
    },
  ],
} as const satisfies ModelFiles;

const soundTagger = {
  directory: "ced-tiny-audio-tagging-int8",
  source:
    "https://huggingface.co/k2-fsa/sherpa-onnx-ced-tiny-audio-tagging-2024-04-19/resolve/efe3a5cfad74e56598d855d055006903adc00e38",
  files: [
    {
      name: "model.int8.onnx",
      size: 6133417,
      sha256: "73aa22e783115f6a4ae169b36089907e07d0fd44795595eddea9c1bfc74cc945",
    },
    {
      name: "class_labels_indices.csv",
      size: 14675,
      sha256: "cdd1049833c4b86127c2773ac0d14a2754b6a6d0d1798002ed5c66e699708429",
    },
  ],
} as const satisfies ModelFiles;

const turnDetector = {
  directory: "smart-turn-v3.2",
  source:
    "https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/f766f81d3cfdf7737ac64aad813d91bbfd56bf93",
  files: [
    {
      name: "smart-turn-v3.2-cpu.onnx",
      size: 8679182,
      sha256: "2bb026316b14a660486a75b1733cd3fbab8c2fd0314dc9af7be49f8cca967e4f",
    },
  ],
} as const satisfies ModelFiles;

export const listeningAids: ReadonlyArray<ModelFiles> = [voiceDetector, soundTagger, turnDetector];

const tiny = {
  ...tinyAids,
  id: "tinyasr",
  kind: "listening",
  name: "TinyASR",
  summary: "The smallest and lightest. Downloads only the languages you speak.",
  languages: tinyLanguages,
  voices: 0,
  parts: tinyPacks,
} as const satisfies CatalogModel;

const parakeet = {
  id: "parakeet-tdt-v3",
  kind: "listening",
  name: "Parakeet TDT v3",
  summary: "Accurate and fast. Best for English and other European languages.",
  languages: [
    "en",
    "bg",
    "hr",
    "cs",
    "da",
    "nl",
    "et",
    "fi",
    "fr",
    "de",
    "el",
    "hu",
    "it",
    "lv",
    "lt",
    "mt",
    "pl",
    "pt",
    "ro",
    "ru",
    "sk",
    "sl",
    "es",
    "sv",
    "uk",
  ],
  voices: 0,
  directory: "parakeet-tdt-0.6b-v3-int8",
  source:
    "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0",
  files: [
    {
      name: "decoder.int8.onnx",
      size: 11845274,
      sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
    },
    {
      name: "encoder.int8.onnx",
      size: 653312901,
      sha256: "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f",
    },
    {
      name: "joiner.int8.onnx",
      size: 6355277,
      sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
    },
    {
      name: "tokens.txt",
      size: 93939,
      sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
    },
  ],
} as const satisfies CatalogModel;

const nemotron = {
  id: "nemotron-streaming",
  kind: "listening",
  name: "Nemotron 3.5 Streaming",
  summary: "Good for European languages, and also knows Arabic, Hindi, Korean and Chinese.",
  languages: [
    "en",
    "ar",
    "zh",
    "cs",
    "da",
    "nl",
    "fi",
    "fr",
    "de",
    "hi",
    "hu",
    "it",
    "ko",
    "pl",
    "pt",
    "ro",
    "ru",
    "es",
    "sv",
    "tr",
    "uk",
    "vi",
  ],
  voices: 0,
  directory: "nemotron-3.5-asr-streaming-0.6b-560ms-int8",
  source: `${huggingFace}/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11/resolve/ab43d895f5985b1bbab8b6eac8607fcdc05343f3`,
  files: [
    {
      name: "encoder.int8.onnx",
      size: 657_601_403,
      sha256: "012e9321373af99021415e0b0eb3ec827b4be3153be6f30d9b448fe65e896e68",
    },
    {
      name: "decoder.int8.onnx",
      size: 14_978_075,
      sha256: "19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0",
    },
    {
      name: "joiner.int8.onnx",
      size: 9_504_438,
      sha256: "4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce",
    },
    {
      name: "tokens.txt",
      size: 131_440,
      sha256: "729cc103155bafa785f9cd45746cd41cabe97eab7182fc04d594129587958f8a",
    },
  ],
} as const satisfies CatalogModel;

const senseVoice = {
  id: "sense-voice",
  kind: "listening",
  name: "SenseVoice",
  summary: "Small and fast. Best for Chinese, Cantonese, Japanese and Korean.",
  languages: ["zh", "yue", "ja", "ko", "en"],
  voices: 0,
  directory: "sense-voice-2024-07-17-int8",
  source:
    "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07",
  files: [
    {
      name: "model.int8.onnx",
      size: 239233841,
      sha256: "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
    },
    {
      name: "tokens.txt",
      size: 315894,
      sha256: "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
    },
  ],
} as const satisfies CatalogModel;

const qwen = {
  id: "qwen3-asr",
  kind: "listening",
  name: "Qwen3-ASR",
  summary: "Knows the most languages and mixes them well, but takes a few seconds to answer.",
  languages: [
    "en",
    "zh",
    "yue",
    "ar",
    "cs",
    "da",
    "nl",
    "fil",
    "fi",
    "fr",
    "de",
    "el",
    "hi",
    "hu",
    "id",
    "it",
    "ja",
    "ko",
    "mk",
    "ms",
    "fa",
    "pl",
    "pt",
    "ro",
    "ru",
    "es",
    "sv",
    "th",
    "tr",
    "vi",
  ],
  voices: 0,
  directory: "qwen3-asr-0.6b-int8",
  source:
    "https://huggingface.co/csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25/resolve/68818b2313fe77bd06f6a7c5068ff3ef59d02b8a",
  files: [
    {
      name: "conv_frontend.onnx",
      size: 44148281,
      sha256: "d22dc4423e0940e49884e903d2ea2f7e5567c14fc1aed97e4e26d6b8f208ef9e",
    },
    {
      name: "decoder.int8.onnx",
      size: 755914231,
      sha256: "4f6885be5959ae26af3089d38ee7972c5fafbeeb1cf8d5e76eab6d8b61ca5771",
    },
    {
      name: "encoder.int8.onnx",
      size: 182491662,
      sha256: "60748d3e6744a57c9c91e1b17424a6c2990567e8adceb0783940c03ed98fa9d9",
    },
    {
      name: "tokenizer/merges.txt",
      size: 1671853,
      sha256: "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    },
    {
      name: "tokenizer/tokenizer_config.json",
      size: 12487,
      sha256: "4942d005604266809309cabc9f4e9cb89ce855d59b14681fdc0e1cc62ea26c4c",
    },
    {
      name: "tokenizer/vocab.json",
      size: 2776833,
      sha256: "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    },
  ],
} as const satisfies CatalogModel;

const supertonic = {
  id: "supertonic-3",
  kind: "speaking",
  name: "Supertonic 3",
  summary: "Fast, with ten voices.",
  languages: [
    "en",
    "ar",
    "bg",
    "hr",
    "cs",
    "da",
    "nl",
    "et",
    "fi",
    "fr",
    "de",
    "el",
    "hi",
    "hu",
    "id",
    "it",
    "ja",
    "ko",
    "lv",
    "lt",
    "pl",
    "pt",
    "ro",
    "ru",
    "sk",
    "sl",
    "es",
    "sv",
    "tr",
    "uk",
    "vi",
  ],
  voices: 10,
  directory: "supertonic-3-int8",
  source: `${huggingFace}/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4`,
  files: [
    {
      name: "vector_estimator.int8.onnx",
      size: 78_400_833,
      sha256: "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd",
    },
    {
      name: "text_encoder.int8.onnx",
      size: 36_416_150,
      sha256: "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
    },
    {
      name: "vocoder.int8.onnx",
      size: 25_991_073,
      sha256: "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152",
    },
    {
      name: "duration_predictor.int8.onnx",
      size: 3_700_147,
      sha256: "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
    },
    {
      name: "voice.bin",
      size: 517_168,
      sha256: "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8",
    },
    {
      name: "unicode_indexer.bin",
      size: 262_144,
      sha256: "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30",
    },
    {
      name: "tts.json",
      size: 8253,
      sha256: "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09",
    },
    {
      name: "LICENSE",
      size: 1070,
      sha256: "0dfe0d0ba84416fe3879d9a34f4909d8d0137c78d1e95834177b0414ac096fa2",
    },
  ],
} as const satisfies CatalogModel;

const melo = {
  id: "melo-zh-en",
  kind: "speaking",
  name: "MeloTTS",
  summary: "For Chinese, with English words in between.",
  languages: ["zh", "en"],
  voices: 1,
  directory: "melo-tts-zh-en",
  source:
    "https://huggingface.co/csukuangfj/vits-melo-tts-zh_en/resolve/a0d5c6a264c0ef92d70d8661d8cc502d79627cd6",
  files: [
    {
      name: "model.onnx",
      size: 170429550,
      sha256: "bf30582eb1b012250a35b1a4a80e7dfbcf8485e7bb9de0d95efbbeef0e4ad86d",
    },
    {
      name: "lexicon.txt",
      size: 6837671,
      sha256: "7236884b02435ac5d10cf69b4be40a61b45aa676b5300f0e412f185748fee528",
    },
    {
      name: "phone.fst",
      size: 88630,
      sha256: "1ac2b6fa56b1442320c4de7db08353bab8963a2b57f365eebcdd3a2d3562f8d7",
    },
    {
      name: "number.fst",
      size: 64482,
      sha256: "743f402181fcfebf76cc2f0546b71fa26476e626fbe4e460fb7b4c3a7a8bd5bd",
    },
    {
      name: "date.fst",
      size: 59154,
      sha256: "eb8aa079ae3cb81d8f4404992f39d61a0cb990947512b5b8d1e54d1f6980e718",
    },
    {
      name: "LICENSE",
      size: 1053,
      sha256: "88a50e5a02bbc2a5c2f084dc19da751aa97b1690f5fda76cd8005c8634d1ca70",
    },
    {
      name: "tokens.txt",
      size: 655,
      sha256: "d18664a7e12bd7ea1022ddaf951e534e136815016c5a809d6b64156bffb4369d",
    },
  ],
} as const satisfies CatalogModel;

export const speechCatalog: ReadonlyArray<CatalogModel> = [
  tiny,
  parakeet,
  nemotron,
  senseVoice,
  qwen,
  supertonic,
  melo,
];

export const directories = {
  detector: voiceDetector.directory,
  tagger: soundTagger.directory,
  turns: turnDetector.directory,
  [parakeet.id]: parakeet.directory,
  [nemotron.id]: nemotron.directory,
  [senseVoice.id]: senseVoice.directory,
  [qwen.id]: qwen.directory,
  [supertonic.id]: supertonic.directory,
  [melo.id]: melo.directory,
};

const completed = "complete";

const urlPath = (file: string) => file.split("/").map(encodeURIComponent).join("/");

const exists = (file: string) =>
  stat(file).then(
    () => true,
    (cause: unknown) => {
      if (hasErrorCode(cause, "ENOENT")) return false;

      throw cause;
    },
  );

type Download = {
  controller: AbortController | null;
  checking: boolean;
  received: number;
  problem: string | null;
};

const sizeOf = (sets: ReadonlyArray<ModelFiles>) =>
  sets.flatMap(({ files }) => files).reduce((sum, file) => sum + file.size, 0);

const catalogModelOf = (model: HuggingFaceModel): CatalogModel => ({
  id: model.id,
  kind: model.kind,
  name: nameOf(model.id),
  summary: "Added from Hugging Face.",
  languages: model.languages,
  voices: model.voices,
  directory: directoryOf(model.id),
  source: `https://huggingface.co/${nameOf(model.id)}/resolve/${model.revision}`,
  files: model.files,
  added: model,
});

class UnusableModel extends Error {}

export class SpeechModels {
  private readonly downloads = new Map<SpeechModelId, Download>();

  constructor(
    readonly directory: string,
    private readonly catalog: ReadonlyArray<CatalogModel>,
    private readonly listeningAids: ReadonlyArray<ModelFiles>,
    private readonly tryModel: ModelTrial,
    private readonly huggingFaceAddress = "https://huggingface.co",
  ) {}

  async status(languages: ReadonlyArray<SpeechLanguage>): Promise<ReadonlyArray<SpeechModel>> {
    const added = await this.added();

    return Promise.all(
      [...this.catalog, ...added].map(async (model) => {
        const { id, kind, name, summary, voices } = model;
        const { controller, checking, received, problem } = this.download(id);
        const size = sizeOf(this.setsOf(model, languages));
        const ready = !controller && (await this.has(model, languages));

        return {
          id,
          kind,
          name,
          summary,
          languages: model.languages,
          voices,
          size,
          received: ready ? size : received,
          added: model.added !== undefined,
          state: ready ? "ready" : checking ? "checking" : controller ? "downloading" : "missing",
          problem,
        };
      }),
    );
  }

  async ready(
    ids: ReadonlyArray<SpeechModelId>,
    languages: ReadonlyArray<SpeechLanguage>,
  ): Promise<boolean> {
    const found = await Promise.all(
      ids.map(async (id) => {
        const model = await this.find(id);

        return model !== undefined && this.has(model, languages);
      }),
    );

    return found.every(Boolean);
  }

  async add(model: HuggingFaceModel): Promise<void> {
    if (await this.find(model.id)) return;

    await this.save(model);
  }

  async start(id: SpeechModelId, languages: ReadonlyArray<SpeechLanguage>): Promise<void> {
    const model = await this.model(id);
    const download = this.download(id);

    if (download.controller || (await this.has(model, languages))) return;
    const controller = new AbortController();

    download.controller = controller;
    download.received = 0;
    download.problem = null;

    void this.fetchAll(model, languages, download, controller.signal)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        download.problem =
          cause instanceof UnusableModel
            ? "Chef can't run this model on this computer. Remove it and choose another one."
            : "The download stopped. Check your connection and disk space, then try again.";

        log.warn({
          action: "speech_download_failed",
          model: id,
          reason: cause instanceof Error ? cause.message : "unknown",
        });
      })
      .finally(() => {
        download.controller = null;
        download.checking = false;
      });
  }

  cancel(id: SpeechModelId): void {
    this.download(id).controller?.abort();
  }

  cancelAll(): void {
    for (const { controller } of this.downloads.values()) controller?.abort();
  }

  async remove(id: SpeechModelId): Promise<void> {
    if (this.download(id).controller)
      throw new SpeechError("Stop the download before you remove the model.");

    const { directory } = await this.model(id);

    this.downloads.delete(id);
    await rm(path.join(this.directory, directory), { recursive: true, force: true });
  }

  private async added(): Promise<ReadonlyArray<CatalogModel>> {
    const root = path.join(this.directory, huggingFaceDirectory);

    const names = await readdir(root).catch((cause: unknown) => {
      if (hasErrorCode(cause, "ENOENT")) return [];

      throw cause;
    });

    const models = await Promise.all(
      names.map((name) =>
        readFile(path.join(root, name, manifestName), "utf8")
          .then(decodeManifest)
          .then(
            (model) => this.withAddress(catalogModelOf(model)),
            (cause: unknown) => {
              log.warn({
                action: "speech_model_unreadable",
                model: name,
                reason: cause instanceof Error ? cause.message : "unknown",
              });

              return null;
            },
          ),
      ),
    );

    return models.filter((model) => model !== null);
  }

  private withAddress(model: CatalogModel): CatalogModel {
    return {
      ...model,
      source: model.source.replace("https://huggingface.co", this.huggingFaceAddress),
    };
  }

  private async save(model: HuggingFaceModel): Promise<void> {
    const directory = path.join(this.directory, directoryOf(model.id));
    const partial = path.join(directory, `${manifestName}.${randomUUID()}.partial`);

    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(partial, JSON.stringify(model));
    await rename(partial, path.join(directory, manifestName));
  }

  private async find(id: SpeechModelId): Promise<CatalogModel | undefined> {
    const models = isHuggingFaceModel(id) ? await this.added() : this.catalog;

    return models.find((item) => item.id === id);
  }

  private async model(id: SpeechModelId): Promise<CatalogModel> {
    const model = await this.find(id);

    if (!model) throw new SpeechError("This voice model isn't available.");

    return model;
  }

  private setsOf(
    model: CatalogModel,
    languages: ReadonlyArray<SpeechLanguage>,
  ): ReadonlyArray<ModelFiles> {
    return [
      ...(model.kind === "listening" ? this.listeningAids : []),
      ...(model.parts?.(languages) ?? []),
      model,
    ];
  }

  private async has(
    model: CatalogModel,
    languages: ReadonlyArray<SpeechLanguage>,
  ): Promise<boolean> {
    const found = await Promise.all(
      this.setsOf(model, languages).map(({ directory }) =>
        exists(path.join(this.directory, directory, completed)),
      ),
    );

    return found.every(Boolean);
  }

  private download(id: SpeechModelId): Download {
    const known = this.downloads.get(id);

    if (known) return known;
    const download: Download = { controller: null, checking: false, received: 0, problem: null };

    this.downloads.set(id, download);

    return download;
  }

  private async fetchAll(
    model: CatalogModel,
    languages: ReadonlyArray<SpeechLanguage>,
    download: Download,
    signal: AbortSignal,
  ): Promise<void> {
    for (const set of this.setsOf(model, languages)) {
      const directory = path.join(this.directory, set.directory);

      await mkdir(directory, { recursive: true, mode: 0o700 });

      for (const file of set.files) {
        const target = path.join(directory, file.name);

        if (await exists(target)) download.received += file.size;
        else
          await this.fetchFile(
            `${set.source}/${urlPath(file.name)}`,
            target,
            file,
            download,
            signal,
          );
      }

      if (set === model && model.added) await this.check(model.added, download, signal);

      await writeFile(path.join(directory, completed), "");
    }
  }

  private async check(
    model: HuggingFaceModel,
    download: Download,
    signal: AbortSignal,
  ): Promise<void> {
    download.checking = true;

    const { voices } = await this.tryModel(model, signal).catch(async (cause: unknown) => {
      if (!signal.aborted)
        await this.keepOnlyManifest(path.join(this.directory, directoryOf(model.id)));

      throw new UnusableModel(cause instanceof Error ? cause.message : "unknown", { cause });
    });

    await this.save({ ...model, voices });
  }

  private async keepOnlyManifest(directory: string): Promise<void> {
    const names = await readdir(directory);

    await Promise.all(
      names
        .filter((name) => name !== manifestName)
        .map((name) => rm(path.join(directory, name), { recursive: true, force: true })),
    );
  }

  private async fetchFile(
    url: string,
    target: string,
    file: ModelFile,
    download: Download,
    signal: AbortSignal,
  ): Promise<void> {
    const response = await fetch(url, { signal });

    if (!response.ok || !response.body)
      throw new Error(`Downloading ${file.name} failed with HTTP ${response.status}.`);

    const partial = `${target}.${randomUUID()}.partial`;
    const hash = file.sha256
      ? createHash("sha256")
      : createHash("sha1").update(`blob ${file.size}\0`);

    let size = 0;

    const measure = new Transform({
      transform: (chunk: Buffer, _encoding, done) => {
        size += chunk.length;
        download.received += chunk.length;
        hash.update(chunk);
        done(size > file.size ? new Error(`${file.name} is larger than expected.`) : null, chunk);
      },
    });

    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await pipeline(Readable.fromWeb(response.body), measure, createWriteStream(partial), {
      signal,
    }).catch(async (cause: unknown) => {
      await rm(partial, { force: true });

      throw cause;
    });

    if (hash.digest("hex") !== (file.sha256 ?? file.gitBlob)) {
      await rm(partial, { force: true });

      throw new Error(`${file.name} doesn't match its checksum.`);
    }

    await rename(partial, target);
  }
}
