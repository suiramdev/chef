import { speechSampleRate } from "@chef/protocol";
import sherpa, { type OfflineModelConfig, type Transducer } from "sherpa-onnx-node";

import type { Transcript } from "./turn-listener";

export const runtime = { numThreads: 4, provider: "cpu", debug: 0 };
const features = { sampleRate: speechSampleRate, featureDim: 80 };
export const shortestRead = speechSampleRate / 10;

const spaceBetweenIdeograms =
  /(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。])/gu;

export const tidy = (text: string) =>
  text.replace(/\s+/g, " ").replace(spaceBetweenIdeograms, "").trim();

export type Ears = { readonly live: boolean; readonly transcript: () => Transcript };

export function wholeEars(modelConfig: OfflineModelConfig, live: boolean): Ears {
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: features,
    modelConfig: { ...runtime, ...modelConfig },
  });

  return {
    live,
    transcript: () => ({
      read: async (samples) => {
        if (samples.length < shortestRead) return "";
        const stream = recognizer.createStream();

        stream.acceptWaveform({ samples, sampleRate: speechSampleRate });

        return tidy((await recognizer.decodeAsync(stream)).text);
      },
    }),
  };
}

export function streamingEars(
  modelConfig: { readonly transducer: Transducer; readonly tokens: string },
  language: string | null,
): Ears {
  const recognizer = new sherpa.OnlineRecognizer({
    featConfig: features,
    modelConfig: {
      ...runtime,
      ...modelConfig,
    },
    decodingMethod: "greedy_search",
  });

  return {
    live: true,
    transcript: () => {
      const stream = recognizer.createStream();
      let read = 0;

      if (language) stream.setOption("language", language);

      return {
        read: async (samples, paused) => {
          const accept = (part: Float32Array) =>
            stream.acceptWaveform({ samples: part, sampleRate: speechSampleRate });

          accept(samples.slice(read));
          read = samples.length;

          if (paused) accept(new Float32Array(speechSampleRate * 0.7));
          while (recognizer.isReady(stream)) recognizer.decode(stream);

          return tidy(recognizer.getResult(stream).text);
        },
      };
    },
  };
}
