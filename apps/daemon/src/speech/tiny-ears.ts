import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import type { SpeechLanguage } from "@chef/domain";
import { speechSampleRate } from "@chef/protocol";
import { Schema } from "effect";

import type { ModelFiles } from "./models";
import { tidy } from "./sherpa-ears";
import { tinyAids, tinyPackOf, tinyRuntime } from "./tiny-packs";
import type { Transcript } from "./turn-listener";

type Pointer = number;

type TinyExports = {
  readonly memory: WebAssembly.Memory;
  tinyasr_alloc(size: number): Pointer;
  tinyasr_dealloc(pointer: Pointer, size: number): void;
  tinyasr_load(
    model: Pointer,
    size: number,
    vad: Pointer,
    vadSize: number,
    error: Pointer,
    errorSize: number,
  ): Pointer;
  tinyasr_file_new(
    model: Pointer,
    language: Pointer,
    beam: number,
    error: Pointer,
    errorSize: number,
  ): Pointer;
  tinyasr_file_push(file: Pointer, samples: Pointer, count: number): void;
  tinyasr_file_finish(file: Pointer): void;
  tinyasr_file_next(file: Pointer): Pointer;
  tinyasr_file_free(file: Pointer): void;
  tinylid_load(model: Pointer, size: number): Pointer;
  tinylid_set_vad(model: Pointer, vad: Pointer, size: number): number;
  tinylid_detect(
    model: Pointer,
    samples: Pointer,
    count: number,
    candidates: Pointer,
    language: Pointer,
    languageSize: number,
    chance: Pointer,
  ): number;
};

const Words = Schema.Array(
  Schema.Struct({ text: Schema.String, join: Schema.optional(Schema.Boolean) }),
);

const decodeWords = Schema.decodeUnknownSync(Schema.fromJsonString(Words));
const unzip = promisify(gunzip);
const errorSize = 512;
const languageSize = 32;
const fast = 1;
const thorough = 0;
const leastChance = 0.4;

const variants: Partial<Record<SpeechLanguage, string>> = {
  ku: "ku-Kurmanji",
  no: "no-Bokmål",
  uz: "uz-Latn",
  zh: "zh-Hans",
};

const codeOf = (language: SpeechLanguage) => variants[language] ?? language;

const checks = [
  { seconds: 1, chance: 0.85 },
  { seconds: 2, chance: 0.75 },
  { seconds: 5, chance: 0.6 },
  { seconds: 10, chance: 0.6 },
];

class TinyRuntime {
  private readonly packs = new Map<string, Promise<Pointer>>();
  private readonly error: Pointer;
  private readonly detector: Pointer;

  constructor(
    private readonly root: string,
    private readonly wasm: TinyExports,
    private readonly vad: Buffer,
    detector: Buffer,
  ) {
    this.error = wasm.tinyasr_alloc(errorSize);
    this.detector = this.withBytes(detector, (model) => wasm.tinylid_load(model, detector.length));

    this.withBytes(vad, (model) => wasm.tinylid_set_vad(this.detector, model, vad.length));
  }

  async read(samples: Float32Array, language: SpeechLanguage, beam: number): Promise<string> {
    const { wasm } = this;
    const pack = await this.pack(language);

    const file = this.withText(codeOf(language), (code) =>
      wasm.tinyasr_file_new(pack, code, beam, this.error, errorSize),
    );

    if (!file) throw new Error(this.text(this.error));
    this.withSamples(samples, (audio) => wasm.tinyasr_file_push(file, audio, samples.length));
    wasm.tinyasr_file_finish(file);

    let heard = "";

    for (;;) {
      const piece = wasm.tinyasr_file_next(file);

      if (!piece) break;

      for (const { text, join } of decodeWords(this.text(piece))) heard += join ? text : ` ${text}`;
    }

    wasm.tinyasr_file_free(file);

    return tidy(heard);
  }

  detect(samples: Float32Array, languages: ReadonlyArray<SpeechLanguage>) {
    const { wasm } = this;

    return this.withBytes(Buffer.alloc(languageSize + 4), (out) => {
      const found = this.withSamples(samples, (audio) =>
        this.withText(languages.map(codeOf).join(","), (candidates) =>
          wasm.tinylid_detect(
            this.detector,
            audio,
            samples.length,
            candidates,
            out,
            languageSize,
            out + languageSize,
          ),
        ),
      );

      const code = this.text(out).split("-")[0];
      const language = languages.find((known) => known === code);

      return found === 1 && language
        ? {
            language,
            chance: new DataView(wasm.memory.buffer).getFloat32(out + languageSize, true),
          }
        : null;
    });
  }

  private pack(language: SpeechLanguage): Promise<Pointer> {
    const pack = tinyPackOf(language);

    if (!pack) throw new Error(`TinyASR doesn't know ${language}.`);
    const opened = this.packs.get(pack.directory) ?? this.load(pack);

    this.packs.set(pack.directory, opened);

    return opened;
  }

  private async load(pack: ModelFiles): Promise<Pointer> {
    const weights = await unpacked(this.root, pack);
    const { wasm, vad } = this;

    const loaded = this.withBytes(weights, (model) =>
      this.withBytes(vad, (voice) =>
        wasm.tinyasr_load(model, weights.length, voice, vad.length, this.error, errorSize),
      ),
    );

    if (!loaded) throw new Error(this.text(this.error));

    return loaded;
  }

  private withBytes<Result>(bytes: Uint8Array, use: (pointer: Pointer) => Result): Result {
    const pointer = this.wasm.tinyasr_alloc(bytes.length);

    new Uint8Array(this.wasm.memory.buffer).set(bytes, pointer);

    const result = use(pointer);

    this.wasm.tinyasr_dealloc(pointer, bytes.length);

    return result;
  }

  private withText<Result>(text: string, use: (pointer: Pointer) => Result): Result {
    return this.withBytes(Buffer.from(`${text}\0`), use);
  }

  private withSamples<Result>(samples: Float32Array, use: (pointer: Pointer) => Result): Result {
    return this.withBytes(
      new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength),
      use,
    );
  }

  private text(pointer: Pointer): string {
    const bytes = new Uint8Array(this.wasm.memory.buffer);

    return Buffer.from(bytes.slice(pointer, bytes.indexOf(0, pointer))).toString();
  }
}

const unpacked = async (root: string, { directory, files }: ModelFiles, name = files[0]?.name) =>
  unzip(await readFile(path.join(root, directory, name ?? "")));

async function openRuntime(root: string): Promise<TinyRuntime> {
  const { directory, files } = tinyRuntime;
  const code = await readFile(path.join(root, directory, files[0]?.name ?? ""));

  const { instance } = await WebAssembly.instantiate(code, {
    env: { now: () => performance.now() / 1000 },
  });

  const [vad, detector] = await Promise.all(
    tinyAids.files.map(({ name }) => unpacked(root, tinyAids, name)),
  );

  if (!vad || !detector) throw new Error("TinyASR is incomplete.");

  // SAFETY: the file is pinned by its checksum, and this is the C interface of that version.
  const wasm = instance.exports as TinyExports;

  return new TinyRuntime(root, wasm, vad, detector);
}

export async function openTinyEars(
  root: string,
  languages: ReadonlyArray<SpeechLanguage>,
): Promise<() => Transcript> {
  const runtime = await openRuntime(root);
  const known = languages.filter((language) => tinyPackOf(language));
  let usual: SpeechLanguage = known[0] ?? "en";

  return () => {
    let language = usual;
    let checked = 0;

    const listenFor = (samples: Float32Array, paused: boolean) => {
      if (known.length < 2) return;
      const seconds = samples.length / speechSampleRate;
      const check = checks.findLast((item) => seconds >= item.seconds);

      if (!paused && (!check || check.seconds <= checked)) return;
      checked = check?.seconds ?? checked;

      const guess = runtime.detect(samples, known);
      const sure = guess !== null && guess.chance >= (check?.chance ?? 1);

      if (guess && (sure || (paused && guess.chance >= leastChance))) language = guess.language;
      if (sure) usual = language;
    };

    return {
      read: async (samples, paused) => {
        listenFor(samples, paused);

        return runtime.read(samples, language, paused ? thorough : fast);
      },
    };
  };
}
