import { readFile } from "node:fs/promises";
import path from "node:path";

import type { HuggingFaceModelId } from "@chef/domain";

import {
  decodeManifest,
  directoryOf,
  manifestName,
  type HuggingFaceEngine,
} from "./hugging-face-model";
import { shortestRead, streamingEars, tidy, wholeEars, type Ears } from "./sherpa-ears";
import { mouthOf, type Mouth } from "./sherpa-mouth";

type SherpaEngine = Extract<HuggingFaceEngine, { type: "sherpa" }>;

async function opened(root: string, id: HuggingFaceModelId) {
  const directory = path.join(root, directoryOf(id));
  const { engine } = await decodeManifest(
    await readFile(path.join(directory, manifestName), "utf8"),
  );

  return { directory, engine, file: (name: string) => path.join(directory, name) };
}

const partsOf = ({ parts }: SherpaEngine, file: (name: string) => string) =>
  Object.fromEntries(Object.entries(parts).map(([role, name]) => [role, file(name)]));

export async function openHuggingFaceEars(
  root: string,
  id: HuggingFaceModelId,
  language: string | null,
): Promise<Ears> {
  const { directory, engine, file } = await opened(root, id);

  if (engine.type === "transformers") {
    const { openListener } = await import("./transformers-engine");
    const read = await openListener(directory, engine);

    return {
      live: false,
      transcript: () => ({
        read: async (samples) =>
          samples.length < shortestRead ? "" : tidy(await read(samples, language)),
      }),
    };
  }

  const { layout } = engine;
  const parts = partsOf(engine, file);
  const tokens = file(engine.tokens);
  const { encoder = "", decoder = "", joiner = "" } = parts;

  if (layout === "streaming-transducer")
    return streamingEars({ transducer: { encoder, decoder, joiner }, tokens }, null);

  const options =
    layout === "senseVoice"
      ? { language: language ?? "auto", useInverseTextNormalization: 1 }
      : layout === "whisper"
        ? { language: /\.en\b/.test(id) ? "en" : (language ?? ""), task: "transcribe" }
        : {};

  return wholeEars(
    {
      [layout]: { ...parts, ...options },
      tokens,
      modelType: layout === "transducer" && /nemo|parakeet/i.test(id) ? "nemo_transducer" : "",
    },
    false,
  );
}

export async function openHuggingFaceMouth(root: string, id: HuggingFaceModelId): Promise<Mouth> {
  const { directory, engine, file } = await opened(root, id);

  if (engine.type === "transformers") {
    const { openSpeaker } = await import("./transformers-engine");
    const say = await openSpeaker(directory, engine);

    return {
      voices: Math.max(1, engine.voices.length),
      say: (text, _language, voice) => say(text, voice),
    };
  }

  return mouthOf(
    {
      [engine.layout]: {
        ...partsOf(engine, file),
        tokens: file(engine.tokens),
        lexicon: engine.lexicons.map(file).join(","),
      },
    },
    engine.rules.map(file),
  );
}
