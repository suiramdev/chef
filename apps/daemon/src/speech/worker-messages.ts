import {
  HuggingFaceModelId,
  ListeningModelId,
  SpeakingModelId,
  SpeechLanguage,
} from "@chef/domain";
import { Heard, SpeechModelKind } from "@chef/protocol";
import { Schema } from "effect";

const Listening = {
  model: ListeningModelId,
  language: Schema.NullOr(SpeechLanguage),
  spokenLanguages: Schema.Array(SpeechLanguage),
};

export const WorkerRequest = Schema.Struct({
  id: Schema.Int,
  task: Schema.Union([
    Schema.Struct({
      type: Schema.Literal("prepare-listening"),
      ...Listening,
    }),
    Schema.Struct({ type: Schema.Literal("prepare-speaking"), model: SpeakingModelId }),
    Schema.Struct({
      type: Schema.Literal("listen"),
      ...Listening,
      listeningId: Schema.String,
      audio: Schema.instanceOf(Uint8Array),
      finish: Schema.Boolean,
    }),
    Schema.Struct({ type: Schema.Literal("stop-listening"), listeningId: Schema.String }),
    Schema.Struct({
      type: Schema.Literal("speak"),
      model: SpeakingModelId,
      text: Schema.String,
      language: Schema.NullOr(SpeechLanguage),
      voice: Schema.Int,
    }),
    Schema.Struct({
      type: Schema.Literal("try-model"),
      kind: SpeechModelKind,
      model: HuggingFaceModelId,
    }),
  ]),
});

export type WorkerTask = (typeof WorkerRequest.Type)["task"];

export const WorkerSpoken = Schema.Struct({
  audio: Schema.instanceOf(Uint8Array),
  sampleRate: Schema.Int,
});

export const WorkerTried = Schema.Struct({ voices: Schema.Int });

export const WorkerReply = Schema.Struct({
  id: Schema.Int,
  result: Schema.optional(Schema.Union([Heard, WorkerSpoken, WorkerTried, Schema.Null])),
  problem: Schema.optional(Schema.String),
});
