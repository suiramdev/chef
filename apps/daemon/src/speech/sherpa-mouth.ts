import sherpa, { type OfflineTtsModel } from "sherpa-onnx-node";

import { runtime } from "./sherpa-ears";

export type Mouth = {
  readonly voices: number;
  readonly say: (
    text: string,
    language: string | null,
    voice: number,
  ) => Promise<{ readonly samples: Float32Array; readonly sampleRate: number }>;
};

export function mouthOf(
  model: OfflineTtsModel,
  rules: ReadonlyArray<string>,
  speed: number = 1,
): Mouth {
  const speaker = new sherpa.OfflineTts({
    model: { ...runtime, ...model },
    ruleFsts: rules.join(","),
    maxNumSentences: 1,
  });

  return {
    voices: speaker.numSpeakers,
    say: (text, language, voice) =>
      speaker.generateAsync({
        text,
        enableExternalBuffer: false,
        generationConfig: new sherpa.GenerationConfig({
          sid: voice,
          speed,
          numSteps: 3,
          extra: { lang: language ?? "na" },
        }),
      }),
  };
}
