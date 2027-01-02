import { speechSampleRate } from "@chef/protocol";

const frame = speechSampleRate / 50;
const pauseFrames = 40;
const onsetFrames = 6;
const leadFrames = 25;
const quietest = 0.006;

export type Listened = {
  readonly speaking: boolean;
  readonly spokenMs: number;
  readonly utterance: Buffer | null;
};

export class PauseDetector {
  private rest = Buffer.alloc(0);
  private kept: Buffer[] = [];
  private noise = quietest;
  private loud = 0;
  private quiet = 0;
  private speaking = false;
  private voiced = 0;

  add(audio: Buffer): Listened {
    const all = Buffer.concat([this.rest, audio]);
    const size = frame * 2;
    let utterance: Buffer | null = null;
    let offset = 0;

    for (; offset + size <= all.length; offset += size)
      utterance = this.frame(all.subarray(offset, offset + size)) ?? utterance;

    this.rest = Buffer.from(all.subarray(offset));

    return { speaking: this.speaking, spokenMs: this.voiced * 20, utterance };
  }

  finish(): Buffer | null {
    return this.speaking ? this.end() : null;
  }

  private frame(audio: Buffer): Buffer | null {
    const level = loudness(audio);
    const voiced = level > Math.max(quietest, this.noise * 3);

    if (!voiced) this.noise = this.noise * 0.95 + level * 0.05;
    this.kept.push(Buffer.from(audio));
    this.loud = voiced ? this.loud + 1 : 0;
    this.quiet = voiced ? 0 : this.quiet + 1;

    if (!this.speaking) {
      this.kept = this.kept.slice(-(leadFrames + onsetFrames));
      this.speaking = this.loud >= onsetFrames;
      this.voiced = this.speaking ? this.loud : 0;

      return null;
    }

    if (voiced) this.voiced += 1;

    return this.quiet >= pauseFrames ? this.end() : null;
  }

  private end(): Buffer {
    const utterance = Buffer.concat(this.kept);

    this.kept = [];
    this.speaking = false;
    this.voiced = 0;
    this.loud = 0;

    return utterance;
  }
}

function loudness(audio: Buffer): number {
  let sum = 0;

  for (let index = 0; index < audio.length; index += 2)
    sum += (audio.readInt16LE(index) / 32_768) ** 2;

  return Math.sqrt(sum / (audio.length / 2));
}
