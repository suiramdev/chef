import { speechSampleRate, type Heard } from "@chef/protocol";

export const frameSamples = 512;

const frameMs = (frameSamples / speechSampleRate) * 1000;
const leadFrames = Math.round(500 / frameMs);
const partialEveryMs = 160;
const checkPauseMs = 240;
const surePauseMs = 400;
const finishedPauseMs = 550;
const unsurePauseMs = 800;
const shortAnswerWords = 2;
const openPauseMs = 1300;
const surelyOpenPauseMs = 1700;
const leastVoice = 0.1;
const soundMs = 1000;
const wordlessPauseMs = 700;
const longSpeechMs = 20_000;

export type Transcript = {
  read(speech: Float32Array, paused: boolean): Promise<string>;
};

export type TurnListenerOptions = {
  readonly voiced: (frame: Float32Array) => boolean;
  readonly voiceChance: (speech: Float32Array) => number;
  readonly finishedChance: (speech: Float32Array) => Promise<number | null>;
  readonly transcript: () => Transcript;
  readonly live: boolean;
};

const openWords = new Set(
  "a an and are because but can could for from if in is like my of on or so that the then this to um uh when with et mais ou de du des le la les un une que qui pour avec euh und aber oder der die das ein eine mit für zu äh y pero o el los las una con para e ma il di per".split(
    " ",
  ),
);

const lastWord = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}]+(?=[^\p{L}]*$)/u)?.[0];

const trailsOff = (text: string) => openWords.has(lastWord(text) ?? "");

export function soundsFinished(text: string): boolean {
  if (!/[.!?。？！]["'”’»)]*$/u.test(text) || text.endsWith("...")) return false;

  return lastWord(text) !== undefined && !trailsOff(text);
}

export function pauseNeeded(text: string, finishedChance: number | null): number {
  const finished = soundsFinished(text);

  if (trailsOff(text)) return surelyOpenPauseMs;
  if (finishedChance === null) return finished ? finishedPauseMs : openPauseMs;
  if (finishedChance >= 0.5) return finished ? surePauseMs : openPauseMs;

  if (!finished) return surelyOpenPauseMs;

  return text.split(" ").length <= shortAnswerWords ? finishedPauseMs : unsurePauseMs;
}

const joined = (...parts: ReadonlyArray<string>) => parts.filter(Boolean).join(" ");

const concat = (parts: ReadonlyArray<Float32Array>) => {
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }

  return all;
};

export class TurnListener {
  private rest = new Float32Array();
  private frames: Float32Array[] = [];
  private transcript: Transcript | null = null;
  private settled = "";
  private text = "";
  private voicedFrames = 0;
  private quietFrames = 0;
  private lastVoiced = 0;
  private readAt = 0;
  private readTook = 0;
  private reading: Promise<void> | null = null;
  private pausedText: string | null = null;
  private finishedChance: number | null = null;
  private askedAt = 0;
  private noise = false;
  private problem: { readonly cause: unknown } | null = null;

  constructor(private readonly options: TurnListenerOptions) {}

  async hear(audio: Float32Array, finish: boolean): Promise<Heard> {
    if (this.problem) throw this.problem.cause;
    const all = concat([this.rest, audio]);
    let offset = 0;

    for (; offset + frameSamples <= all.length; offset += frameSamples)
      this.add(all.slice(offset, offset + frameSamples));

    this.rest = all.slice(offset);

    if (finish) return this.finish();
    if (!this.transcript) return this.heard(false);

    this.askIfFinished(this.transcript);
    this.readWhenUseful(this.transcript);

    return this.pauseEnds() ? this.end() : this.heard(false);
  }

  private add(frame: Float32Array): void {
    const voiced = this.options.voiced(frame);

    this.frames.push(frame);

    if (voiced) {
      this.transcript ??= this.options.transcript();
      this.voicedFrames += 1;
      this.quietFrames = 0;
      this.pausedText = null;
      this.finishedChance = null;
      this.lastVoiced = this.frames.length;
    } else if (this.transcript) this.quietFrames += 1;
    else this.frames = this.frames.slice(-leadFrames);
  }

  private askIfFinished(transcript: Transcript): void {
    if (this.quietFrames * frameMs < checkPauseMs || this.askedAt === this.lastVoiced) return;
    const spoken = this.lastVoiced;

    this.askedAt = spoken;
    void this.options.finishedChance(concat(this.frames)).then((chance) => {
      if (this.transcript === transcript && this.lastVoiced === spoken)
        this.finishedChance = chance;
    });
  }

  private readWhenUseful(transcript: Transcript): void {
    if (this.reading) return;
    const quiet = this.quietFrames * frameMs;
    const paused = quiet >= checkPauseMs;
    const since = (this.frames.length - this.readAt) * frameMs;

    if (paused ? this.pausedText !== null : since < this.readEvery()) return;

    this.noise = this.soundsLikeNoise();

    if (!paused && !this.options.live) {
      this.readAt = this.frames.length;

      return;
    }

    this.reading = this.read(transcript, paused).finally(() => {
      this.reading = null;
    });
  }

  private soundsLikeNoise(): boolean {
    const recent = this.frames.slice(
      Math.max(0, this.lastVoiced - Math.round(soundMs / frameMs) - leadFrames),
    );

    return this.options.voiceChance(concat(recent)) < leastVoice;
  }

  private readEvery(): number {
    return Math.max(partialEveryMs, this.readTook * 2);
  }

  private async read(transcript: Transcript, paused: boolean): Promise<void> {
    const started = performance.now();
    const spoken = this.lastVoiced;

    this.readAt = this.frames.length;
    const speech = concat(this.frames);

    await transcript.read(speech, paused).then(
      (text) => {
        this.readTook = performance.now() - started;

        if (this.transcript !== transcript) return;
        this.text = text;

        if (paused && this.lastVoiced === spoken) this.pausedText = text;
      },
      (cause: unknown) => {
        this.problem = { cause };
      },
    );
  }

  private pauseEnds(): boolean {
    if (this.pausedText === null) return false;
    const quiet = this.quietFrames * frameMs;
    const text = joined(this.settled, this.pausedText);

    if (!text) return quiet >= wordlessPauseMs;
    if (quiet >= pauseNeeded(text, this.finishedChance)) return true;

    if (this.frames.length * frameMs >= longSpeechMs) {
      this.settled = text;
      this.text = "";
      this.pausedText = null;
      this.frames = [];
      this.readAt = 0;
      this.lastVoiced = 0;
      this.askedAt = 0;
      this.transcript = this.options.transcript();
    }

    return false;
  }

  private async finish(): Promise<Heard> {
    const { transcript } = this;

    await this.reading;

    if (transcript && this.pausedText === null) await this.read(transcript, true);
    if (this.problem) throw this.problem.cause;

    return this.end();
  }

  private end(): Heard {
    const heard = this.heard(true);

    this.frames = [];
    this.transcript = null;
    this.settled = "";
    this.text = "";
    this.voicedFrames = 0;
    this.quietFrames = 0;
    this.lastVoiced = 0;
    this.readAt = 0;
    this.pausedText = null;
    this.finishedChance = null;
    this.askedAt = 0;
    this.noise = false;

    return heard;
  }

  private heard(over: boolean): Heard {
    const text = joined(this.settled, this.text);

    return {
      text,
      speaking: this.transcript !== null && !over,
      spokenMs: Math.round(this.voicedFrames * frameMs),
      noise: this.noise,
      ended: over && text !== "",
    };
  }
}
