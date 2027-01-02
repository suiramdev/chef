import path from "node:path";

import { HuggingFaceModelId, SpeechLanguage } from "@chef/domain";
import { SpeechModelKind } from "@chef/protocol";
import { Schema } from "effect";

const ModelFile = Schema.Struct({
  name: Schema.String,
  size: Schema.Int,
  sha256: Schema.optional(Schema.String),
  gitBlob: Schema.optional(Schema.String),
});

export type ModelFile = typeof ModelFile.Type;

const SherpaParts = Schema.Record(Schema.String, Schema.String);

export const HuggingFaceEngine = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("transformers"),
    dtypes: Schema.Record(
      Schema.String,
      Schema.Literals(["q8", "q4", "int8", "uint8", "bnb4", "fp32"]),
    ),
    voices: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("sherpa"),
    layout: Schema.Literals([
      "transducer",
      "streaming-transducer",
      "whisper",
      "moonshine",
      "senseVoice",
      "paraformer",
      "omnilingual",
      "nemoCtc",
      "zipformerCtc",
      "vits",
      "kokoro",
      "kitten",
    ]),
    parts: SherpaParts,
    tokens: Schema.String,
    lexicons: Schema.Array(Schema.String),
    rules: Schema.Array(Schema.String),
  }),
]);

export type HuggingFaceEngine = typeof HuggingFaceEngine.Type;

export const HuggingFaceModel = Schema.Struct({
  id: HuggingFaceModelId,
  kind: SpeechModelKind,
  revision: Schema.String,
  languages: Schema.Array(SpeechLanguage),
  voices: Schema.Int,
  files: Schema.Array(ModelFile),
  engine: HuggingFaceEngine,
});

export type HuggingFaceModel = typeof HuggingFaceModel.Type;

export const huggingFaceDirectory = "hugging-face";
export const manifestName = "chef-model.json";

export const nameOf = (id: HuggingFaceModelId) => id.slice("hf:".length);

export const directoryOf = (id: HuggingFaceModelId) =>
  path.join(huggingFaceDirectory, nameOf(id).replace("/", "--"));

export const isHuggingFaceModel = Schema.is(HuggingFaceModelId);

export const decodeManifest = Schema.decodeUnknownPromise(Schema.fromJsonString(HuggingFaceModel));
