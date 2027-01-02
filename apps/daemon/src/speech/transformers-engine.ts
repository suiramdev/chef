import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { env, pipeline, Tensor } from "@huggingface/transformers";
import { Schema } from "effect";
import * as onnx from "onnxruntime-web/wasm";

import type { HuggingFaceEngine } from "./hugging-face-model";

type Engine = Extract<HuggingFaceEngine, { type: "transformers" }>;

const threads = 4;

const WhisperConfig = Schema.Struct({
  decoder_start_token_id: Schema.Int,
  lang_to_id: Schema.Record(Schema.String, Schema.Int),
});

const isWhisper = Schema.is(WhisperConfig);

const joined = (parts: ReadonlyArray<Float32Array>) =>
  Float32Array.from(parts.flatMap((part) => [...part]));

async function prepare() {
  onnx.env.wasm.numThreads = threads;
  onnx.env.wasm.wasmBinary = new Uint8Array(
    await readFile(fileURLToPath(new URL("./speech-turns.wasm", import.meta.url))),
  ).buffer;

  onnx.env.wasm.wasmPaths = { mjs: new URL("./speech-threads.mjs", import.meta.url).href };

  env.allowRemoteModels = false;
}

async function loadRecognizer(directory: string, { dtypes }: Engine) {
  await prepare();

  return pipeline("automatic-speech-recognition", directory, { dtype: dtypes });
}

let kept: { directory: string; recognizer: ReturnType<typeof loadRecognizer> } | undefined;

async function recognizerOf(directory: string, engine: Engine) {
  if (kept?.directory !== directory) {
    const previous = kept;

    kept = { directory, recognizer: loadRecognizer(directory, engine) };
    await previous?.recognizer.then((recognizer) => recognizer.dispose());
  }

  return kept.recognizer;
}

export async function openListener(directory: string, engine: Engine) {
  const recognizer = await recognizerOf(directory, engine);
  const config = recognizer.model.generation_config;
  const whisper = isWhisper(config) ? config : null;

  const spoken = async (samples: Float32Array) => {
    if (!whisper) return null;
    const heard: unknown = await recognizer.model.generate({
      ...(await recognizer.processor(samples)),
      decoder_input_ids: new Tensor("int64", [BigInt(whisper.decoder_start_token_id)], [1, 1]),
      max_new_tokens: 1,
    });

    const token = heard instanceof Tensor ? Number(heard.data.at(-1)) : null;
    const code = Object.entries(whisper.lang_to_id).find(([, id]) => id === token)?.[0];

    return code?.slice(2, -2) ?? null;
  };

  return async (samples: Float32Array, language: string | null): Promise<string> => {
    const known =
      language && whisper && Object.hasOwn(whisper.lang_to_id, `<|${language}|>`) ? language : null;

    const chosen = whisper
      ? (known ?? (await spoken(samples)))
      : recognizer.model.config.model_type === "cohere_asr"
        ? language
        : null;

    const { text } = await recognizer(samples, chosen ? { language: chosen } : {});

    return text;
  };
}

export async function openSpeaker(directory: string, { dtypes, voices }: Engine) {
  await prepare();

  const speaker = await pipeline("text-to-speech", directory, { dtype: dtypes });

  const embeddings = async (voice: number) => {
    const file = voices[voice] ?? voices[0];

    return file
      ? new Float32Array(new Uint8Array(await readFile(path.join(directory, file))).buffer)
      : undefined;
  };

  return async (text: string, voice: number) => {
    const { audio, sampling_rate: sampleRate } = await speaker(text, {
      speaker_embeddings: await embeddings(voice),
    });

    return { samples: Array.isArray(audio) ? joined(audio) : audio, sampleRate };
  };
}
