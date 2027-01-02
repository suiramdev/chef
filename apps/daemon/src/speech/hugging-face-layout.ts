import type { SpeechModelKind } from "@chef/protocol";

import type { HuggingFaceEngine } from "./hugging-face-model";

type Layout = {
  readonly type: "runnable";
  readonly engine: HuggingFaceEngine;
  readonly files: ReadonlyArray<string>;
};

export type Runnable = Layout | { readonly type: "unusable"; readonly problem: string };

export type Repository = {
  readonly name: string;
  readonly modelType: string | undefined;
  readonly files: ReadonlyArray<string>;
};

const unknownFormat =
  "Chef can't run this format. Look for a version with ONNX files, or run the model on a speech server.";

const needsPhonemes = "This voice needs a pronunciation tool that Chef doesn't include.";

const transformersTypes: Record<SpeechModelKind, ReadonlySet<string>> = {
  listening: new Set([
    "whisper",
    "lite-whisper",
    "moonshine",
    "wav2vec2",
    "wav2vec2-bert",
    "unispeech",
    "unispeech-sat",
    "hubert",
    "parakeet_ctc",
    "cohere_asr",
  ]),
  speaking: new Set(["vits", "supertonic", "gradium_phonon_tts"]),
};

const voicedTypes = new Set(["supertonic", "gradium_phonon_tts"]);

const dtypes = [
  ["q8", "_quantized"],
  ["q4", "_q4"],
  ["int8", "_int8"],
  ["uint8", "_uint8"],
  ["bnb4", "_bnb4"],
  ["fp32", ""],
] as const;

const anyDtype = /_(?:quantized|q4|q4f16|int8|uint8|bnb4|fp16|q2|q2f16|q1|q1f16)$/;

const safe = (file: string) =>
  !/[\\:*?"<>|]/.test(file) && file.split("/").every((part) => !["", ".", ".."].includes(part));

function transformersLayout({ modelType, files }: Repository): Runnable {
  const graphs = files.flatMap((file) => file.match(/^onnx\/([^/]+)\.onnx$/)?.[1] ?? []);
  const sessions = new Set(graphs.map((graph) => graph.replace(anyDtype, "")));

  if (sessions.has("decoder_model_merged"))
    for (const spare of ["decoder_model", "decoder_with_past_model"]) sessions.delete(spare);

  const chosen = [...sessions].flatMap((session) => {
    const found = dtypes.find(([, suffix]) => graphs.includes(session + suffix));

    return found ? [{ session, dtype: found[0], graph: session + found[1] }] : [];
  });

  const voices = files.filter((file) => /^voices\/[^/]+\.bin$/.test(file));

  if (!modelType || chosen.length === 0 || (voicedTypes.has(modelType) && voices.length === 0))
    return { type: "unusable", problem: unknownFormat };

  const weights = new Set(
    chosen.flatMap(({ graph }) =>
      files.filter(
        (file) => file === `onnx/${graph}.onnx` || file.startsWith(`onnx/${graph}.onnx_data`),
      ),
    ),
  );

  return {
    type: "runnable",
    engine: {
      type: "transformers",
      dtypes: Object.fromEntries(chosen.map(({ session, dtype }) => [session, dtype])),
      voices: voicedTypes.has(modelType) ? voices : [],
    },
    files: files.filter(
      (file) =>
        weights.has(file) ||
        /^[^/]+\.(?:json|txt|model)$/.test(file) ||
        (voicedTypes.has(modelType) && voices.includes(file)),
    ),
  };
}

type SherpaEngine = Extract<HuggingFaceEngine, { type: "sherpa" }>;

function sherpaLayout(kind: SpeechModelKind, { name, files }: Repository): Runnable {
  const graphs = files.filter((file) => /^[^/]+\.onnx$/.test(file));

  const graph = (role: RegExp) => {
    const found = graphs.filter((file) => role.test(file));

    return found.find((file) => file.includes("int8")) ?? found[0];
  };

  const tokens = files.find((file) => /^[^/]*tokens\.txt$/.test(file));

  const layout = (
    chosen: SherpaEngine["layout"],
    roles: Record<string, string | undefined>,
    extras: Partial<Pick<SherpaEngine, "lexicons" | "rules">> = {},
  ): Runnable => {
    const parts = Object.entries(roles).flatMap(([role, file]) => (file ? [[role, file]] : []));

    if (!tokens || parts.length < Object.keys(roles).length)
      return { type: "unusable", problem: unknownFormat };

    const engine: SherpaEngine = {
      type: "sherpa",
      layout: chosen,
      parts: Object.fromEntries(parts),
      tokens,
      lexicons: [],
      rules: [],
      ...extras,
    };

    const weights = files.filter((file) => /^[^/]+\.(?:weights|data|onnx_data)$/.test(file));

    return {
      type: "runnable",
      engine,
      files: [
        ...new Set([
          ...Object.values(engine.parts),
          tokens,
          ...engine.lexicons,
          ...engine.rules,
          ...weights,
        ]),
      ],
    };
  };

  if (kind === "speaking") {
    const voices = files.find((file) => file === "voices.bin");
    const lexicons = files.filter((file) => /^lexicon(?!-gb).*\.txt$/.test(file));
    const rules = files.filter((file) => /^[^/]+\.fst$/.test(file));
    const model = graph(/./);

    if (!/piper|vits|melo|kokoro|kitten/i.test(name))
      return { type: "unusable", problem: unknownFormat };

    if (lexicons.length === 0) return { type: "unusable", problem: needsPhonemes };
    if (/kokoro/i.test(name)) return layout("kokoro", { model, voices }, { lexicons, rules });
    if (/kitten/i.test(name)) return layout("kitten", { model, voices }, { lexicons, rules });

    return layout("vits", { model }, { lexicons, rules });
  }

  const encoder = graph(/encoder/);
  const decoder = graph(/decoder/);
  const joiner = graph(/joiner/);

  if (joiner)
    return layout(/streaming/i.test(name) ? "streaming-transducer" : "transducer", {
      encoder,
      decoder,
      joiner,
    });

  if (/whisper/i.test(name)) return layout("whisper", { encoder, decoder });
  if (/moonshine/i.test(name))
    return layout("moonshine", {
      preprocessor: graph(/^preprocess/),
      encoder: graph(/^encode/),
      uncachedDecoder: graph(/^uncached_decode/),
      cachedDecoder: graph(/^cached_decode/),
    });

  const model = graph(/^model/);

  if (/streaming/i.test(name)) return { type: "unusable", problem: unknownFormat };
  if (/sense-?voice/i.test(name)) return layout("senseVoice", { model });
  if (/paraformer/i.test(name)) return layout("paraformer", { model });
  if (/omnilingual/i.test(name)) return layout("omnilingual", { model });
  if (/zipformer.*ctc/i.test(name)) return layout("zipformerCtc", { model });
  if (/(?:nemo|parakeet).*ctc|ctc.*nemo/i.test(name)) return layout("nemoCtc", { model });

  return { type: "unusable", problem: unknownFormat };
}

export function layoutOf(kind: SpeechModelKind, repository: Repository): Runnable {
  const found = { ...repository, files: repository.files.filter(safe) };

  return found.modelType && transformersTypes[kind].has(found.modelType)
    ? transformersLayout(found)
    : sherpaLayout(kind, found);
}
