declare module "sherpa-onnx-node" {
  type Runtime = {
    numThreads: number;
    provider: string;
    debug: number;
  };

  type Audio = { samples: Float32Array; sampleRate: number };

  type Features = { sampleRate: number; featureDim: number };

  export type Transducer = { encoder: string; decoder: string; joiner: string };

  export type OfflineModelConfig = {
    tokens: string;
    modelType?: string;
    transducer?: Transducer;
    senseVoice?: { model: string; language: string; useInverseTextNormalization: number };
    whisper?: Record<string, string>;
    moonshine?: Record<string, string>;
    paraformer?: Record<string, string>;
    omnilingual?: Record<string, string>;
    nemoCtc?: Record<string, string>;
    zipformerCtc?: Record<string, string>;
    qwen3Asr?: { convFrontend: string; encoder: string; decoder: string; tokenizer: string };
  };

  export class OnlineStream {
    acceptWaveform(audio: Audio): void;
    setOption(key: string, value: string): void;
  }

  export class OnlineRecognizer {
    constructor(config: {
      featConfig: Features;
      modelConfig: Runtime & { transducer: Transducer; tokens: string };
      decodingMethod: string;
    });
    createStream(): OnlineStream;
    isReady(stream: OnlineStream): boolean;
    decode(stream: OnlineStream): void;
    getResult(stream: OnlineStream): { text: string };
  }

  export class OfflineStream {
    acceptWaveform(audio: Audio): void;
  }

  export class OfflineRecognizer {
    constructor(config: { featConfig: Features; modelConfig: Runtime & OfflineModelConfig });
    createStream(): OfflineStream;
    decodeAsync(stream: OfflineStream): Promise<{ text: string }>;
  }

  export class Vad {
    constructor(
      config: Runtime & {
        sileroVad: {
          model: string;
          threshold: number;
          minSpeechDuration: number;
          minSilenceDuration: number;
          maxSpeechDuration: number;
          windowSize: number;
        };
        sampleRate: number;
      },
      bufferSeconds: number,
    );
    acceptWaveform(samples: Float32Array): void;
    isEmpty(): boolean;
    isDetected(): boolean;
    pop(): void;
  }

  export class AudioTagging {
    constructor(config: { model: Runtime & { ced: string }; labels: string; topK: number });
    createStream(): OfflineStream;
    compute(stream: OfflineStream, topK: number): ReadonlyArray<{ name: string; prob: number }>;
  }

  export class GenerationConfig {
    constructor(config: {
      sid: number;
      speed: number;
      numSteps: number;
      extra: Record<string, string>;
    });
  }

  export type OfflineTtsModel = {
    supertonic?: Record<string, string>;
    vits?: Record<string, string>;
    kokoro?: Record<string, string>;
    kitten?: Record<string, string>;
  };

  export class OfflineTts {
    readonly numSpeakers: number;
    constructor(config: {
      model: Runtime & OfflineTtsModel;
      ruleFsts: string;
      maxNumSentences: number;
    });
    generateAsync(request: {
      text: string;
      enableExternalBuffer: boolean;
      generationConfig: GenerationConfig;
    }): Promise<Audio>;
  }

  const sherpa: {
    OnlineRecognizer: typeof OnlineRecognizer;
    OfflineRecognizer: typeof OfflineRecognizer;
    Vad: typeof Vad;
    AudioTagging: typeof AudioTagging;
    OfflineTts: typeof OfflineTts;
    GenerationConfig: typeof GenerationConfig;
  };

  export default sherpa;
}
