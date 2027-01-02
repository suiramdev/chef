import path from "node:path";

import type { ListeningModelId, SpeakingModelId, SpeechLanguage } from "@chef/domain";
import { speechSampleRate, type Heard } from "@chef/protocol";
import { Effect, Schema } from "effect";
import sherpa from "sherpa-onnx-node";

import { pcmOf, samplesOf } from "./audio";
import { openHuggingFaceEars, openHuggingFaceMouth } from "./hugging-face-engine";
import { isHuggingFaceModel } from "./hugging-face-model";
import { directories } from "./models";
import { runtime, streamingEars, wholeEars, type Ears } from "./sherpa-ears";
import { mouthOf, type Mouth } from "./sherpa-mouth";
import { openTinyEars } from "./tiny-ears";
import { frameSamples, TurnListener } from "./turn-listener";
import { openTurnModel } from "./turn-model";
import { WorkerRequest, type WorkerTask } from "./worker-messages";

const root = process.argv[2] ?? "";

const inside = (model: keyof typeof directories) => (file: string) =>
  path.join(root, directories[model], file);

async function openEars(
  model: ListeningModelId,
  language: SpeechLanguage | null,
  spokenLanguages: ReadonlyArray<SpeechLanguage>,
): Promise<Ears> {
  if (isHuggingFaceModel(model)) return openHuggingFaceEars(root, model, language);

  if (model === "tinyasr")
    return {
      live: true,
      transcript: await openTinyEars(root, language ? [language] : spokenLanguages),
    };

  const file = inside(model);

  if (model === "nemotron-streaming")
    return streamingEars(
      {
        transducer: {
          encoder: file("encoder.int8.onnx"),
          decoder: file("decoder.int8.onnx"),
          joiner: file("joiner.int8.onnx"),
        },
        tokens: file("tokens.txt"),
      },
      language,
    );

  if (model === "parakeet-tdt-v3")
    return wholeEars(
      {
        transducer: {
          encoder: file("encoder.int8.onnx"),
          decoder: file("decoder.int8.onnx"),
          joiner: file("joiner.int8.onnx"),
        },
        tokens: file("tokens.txt"),
        modelType: "nemo_transducer",
      },
      true,
    );

  if (model === "sense-voice")
    return wholeEars(
      {
        senseVoice: {
          model: file("model.int8.onnx"),
          language: language ?? "auto",
          useInverseTextNormalization: 1,
        },
        tokens: file("tokens.txt"),
      },
      true,
    );

  return wholeEars(
    {
      qwen3Asr: {
        convFrontend: file("conv_frontend.onnx"),
        encoder: file("encoder.int8.onnx"),
        decoder: file("decoder.int8.onnx"),
        tokenizer: file("tokenizer"),
      },
      tokens: "",
    },
    false,
  );
}

async function openMouth(model: SpeakingModelId): Promise<Mouth> {
  if (isHuggingFaceModel(model)) return openHuggingFaceMouth(root, model);

  const file = inside(model);

  if (model === "melo-zh-en")
    return mouthOf(
      {
        vits: {
          model: file("model.onnx"),
          lexicon: file("lexicon.txt"),
          tokens: file("tokens.txt"),
        },
      },
      ["phone.fst", "date.fst", "number.fst"].map(file),
    );

  return mouthOf(
    {
      supertonic: {
        durationPredictor: file("duration_predictor.int8.onnx"),
        textEncoder: file("text_encoder.int8.onnx"),
        vectorEstimator: file("vector_estimator.int8.onnx"),
        vocoder: file("vocoder.int8.onnx"),
        ttsJson: file("tts.json"),
        unicodeIndexer: file("unicode_indexer.bin"),
        voiceStyle: file("voice.bin"),
      },
    },
    [],
    1.1,
  );
}

function latest<Key extends ReadonlyArray<string | null | ReadonlyArray<string>>, Value>(
  open: (...key: Key) => Value,
) {
  let kept: { readonly name: string; readonly value: Value } | undefined;

  return (...key: Key): Value => {
    const name = JSON.stringify(key);

    if (kept?.name !== name) kept = { name, value: open(...key) };

    return kept.value;
  };
}

const ears = latest(openEars);
const mouth = latest(openMouth);
const listeners = new Map<string, TurnListener>();

function detector() {
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: inside("detector")("silero_vad.onnx"),
        threshold: 0.5,
        minSpeechDuration: 0.1,
        minSilenceDuration: 0.1,
        maxSpeechDuration: 60,
        windowSize: frameSamples,
      },
      sampleRate: speechSampleRate,
      numThreads: 1,
      provider: "cpu",
      debug: 0,
    },
    90,
  );

  return (frame: Float32Array) => {
    vad.acceptWaveform(frame);

    while (!vad.isEmpty()) vad.pop();

    return vad.isDetected();
  };
}

const voices =
  /^(?:Speech|Male speech|Female speech|Child speech|Conversation|Narration|Babbling|Shout|Yell|Children shouting|Whispering)/;

const allSounds = 527;

const voiceChance = latest(() => {
  const tagger = new sherpa.AudioTagging({
    model: { ...runtime, numThreads: 1, ced: inside("tagger")("model.int8.onnx") },
    labels: inside("tagger")("class_labels_indices.csv"),
    topK: allSounds,
  });

  return (samples: Float32Array) => {
    const stream = tagger.createStream();

    stream.acceptWaveform({ samples, sampleRate: speechSampleRate });

    return tagger
      .compute(stream, allSounds)
      .reduce((most, { name, prob }) => (voices.test(name) ? Math.max(most, prob) : most), 0);
  };
});

const finishedChance = latest(() => openTurnModel(inside("turns")("smart-turn-v3.2-cpu.onnx")));

async function listenerOf({
  listeningId,
  model,
  language,
  spokenLanguages,
}: Extract<WorkerTask, { type: "listen" }>): Promise<TurnListener> {
  const known = listeners.get(listeningId);

  if (known) return known;
  const listener = new TurnListener({
    voiced: detector(),
    voiceChance: voiceChance(),
    finishedChance: finishedChance(),
    ...(await ears(model, language, spokenLanguages)),
  });

  listeners.set(listeningId, listener);

  return listener;
}

async function listen(task: Extract<WorkerTask, { type: "listen" }>): Promise<Heard> {
  const listener = await listenerOf(task);

  if (task.finish) listeners.delete(task.listeningId);

  return listener.hear(samplesOf(Buffer.from(task.audio)), task.finish);
}

async function speak({ model, text, language, voice }: Extract<WorkerTask, { type: "speak" }>) {
  const { say } = await mouth(model);
  const { samples, sampleRate } = await say(text, language, voice);

  return { audio: pcmOf(samples), sampleRate };
}

async function tryModel({ kind, model }: Extract<WorkerTask, { type: "try-model" }>) {
  if (kind === "listening") {
    const { transcript } = await ears(model, null, []);

    await transcript().read(new Float32Array(speechSampleRate), true);

    return { voices: 0 };
  }

  const { say, voices } = await mouth(model);
  const { samples } = await say("Hello.", null, 0);

  if (samples.length === 0) throw new Error("The model said nothing.");

  return { voices };
}

async function perform(task: WorkerTask) {
  if (task.type === "try-model") return tryModel(task);
  if (task.type === "listen") return listen(task);
  if (task.type === "speak") return speak(task);
  if (task.type === "prepare-listening") {
    const quiet = new Float32Array(speechSampleRate / 2);

    voiceChance()(quiet);
    await Promise.all([
      finishedChance()(quiet),
      ears(task.model, task.language, task.spokenLanguages).then((opened) =>
        opened.transcript().read(quiet, true),
      ),
    ]);
  } else if (task.type === "prepare-speaking")
    await speak({ ...task, type: "speak", text: "OK.", language: null, voice: 0 });
  else listeners.delete(task.listeningId);

  return null;
}

process.on("message", (message) => {
  const { id, task } = Schema.decodeUnknownSync(WorkerRequest)(message);

  void Effect.runPromise(
    Effect.tryPromise({ try: () => perform(task), catch: (cause) => cause }).pipe(
      Effect.map((result) => ({ id, result })),
      Effect.catch((cause) =>
        Effect.succeed({ id, problem: cause instanceof Error ? cause.message : "Unknown error" }),
      ),
    ),
  ).then((reply) => process.send?.(reply));
});

process.on("disconnect", () => process.exit(0));
