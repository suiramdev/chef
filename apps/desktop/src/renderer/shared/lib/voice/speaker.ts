import { loudnessOf } from "./loudness";

const softly = 0.18;
const fadeSeconds = 0.04;

export type Playback = {
  readonly finished: Promise<void>;
  progress(): number;
};

export class Speaker {
  private readonly context = new AudioContext();
  private readonly output = new GainNode(this.context);
  private playing: AudioBufferSourceNode | null = null;
  readonly level = loudnessOf(this.output);

  constructor() {
    this.output.connect(this.context.destination);
  }

  decode(audio: Uint8Array<ArrayBuffer>): Promise<AudioBuffer> {
    return this.context.decodeAudioData(audio.buffer);
  }

  play(buffer: AudioBuffer): Playback {
    const source = new AudioBufferSourceNode(this.context, { buffer });
    const { promise, resolve } = Promise.withResolvers<void>();
    const started = this.context.currentTime;

    void this.context.resume();
    source.addEventListener("ended", () => resolve(), { once: true });
    source.connect(this.output);
    this.playing = source;
    source.start();

    return {
      finished: promise,
      progress: () => Math.min(1, (this.context.currentTime - started) / buffer.duration),
    };
  }

  soften(soft: boolean): void {
    this.output.gain.setTargetAtTime(soft ? softly : 1, this.context.currentTime, fadeSeconds);
  }

  stop(): void {
    this.playing?.stop();
    this.playing = null;
  }

  close(): void {
    this.stop();
    void this.context.close();
  }
}
