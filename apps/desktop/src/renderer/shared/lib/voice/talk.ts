import { heardTextLimit, type SpokenMessage } from "@chef/domain";
import type { Heard } from "@chef/protocol";

import { isAcknowledgement, isCommand, isHum, wordsOf } from "./listening-sounds";
import type { Speaker } from "./speaker";
import { sentencesReady } from "./spoken-text";

const noticedMs = 90;
const wordlessInterruptionMs = 900;
const noiseKnownMs = 200;
const echoShare = 0.8;
const echoMemory = 2;
const saidMemory = 12;
const clearWords = 2;
const clearWordMs = 450;

export type Reply = { readonly id: string; readonly text: string; readonly complete: boolean };

export type TalkState = {
  readonly hearing: string | null;
  readonly speaking: boolean;
  readonly fetching: boolean;
};

type Sentence = { readonly replyId: string; readonly text: string };

type TalkOptions = {
  readonly speaker: Pick<Speaker, "decode" | "play" | "soften" | "stop" | "close">;
  readonly alreadySaid: ReadonlyArray<Pick<Reply, "id">>;
  readonly speak: (text: string) => Promise<Uint8Array<ArrayBuffer>>;
  readonly say: (text: string, spoken: SpokenMessage) => void;
  readonly onChange: (state: TalkState) => void;
  readonly onProblem: (cause: unknown) => void;
};

export function soundsLikeEcho(heard: string, spoken: ReadonlyArray<string>): boolean {
  const words = wordsOf(heard);

  if (words.length < 4) return false;
  const known = new Set(spoken.flatMap(wordsOf));

  return words.filter((word) => known.has(word)).length / words.length >= echoShare;
}

function repeatsAFewWords(heard: string, spoken: ReadonlyArray<string>): boolean {
  const words = wordsOf(heard);

  return (
    words.length > 0 &&
    words.length < 4 &&
    spoken.some((sentence) => ` ${wordsOf(sentence).join(" ")} `.includes(` ${words.join(" ")} `))
  );
}

function beginningOf(text: string, share: number): string {
  const words = text.split(" ");

  return words.slice(0, Math.floor(words.length * share)).join(" ");
}

export class Talk {
  private readonly known: Set<string>;
  private readonly taken = new Map<string, number>();
  private queue: Sentence[] = [];
  private said: Sentence[] = [];
  private recent: string[] = [];
  private current: { readonly sentence: Sentence; readonly progress: () => number } | null = null;
  private turn = 0;
  private pumping = false;
  private closed = false;
  private userHasFloor = false;
  private overlapped = false;
  private shown: TalkState = { hearing: null, speaking: false, fetching: false };
  private interrupted: {
    readonly heard: string;
    readonly rest: Sentence[];
  } | null = null;

  constructor(private readonly options: TalkOptions) {
    this.known = new Set(options.alreadySaid.map(({ id }) => id));
  }

  replies(replies: ReadonlyArray<Reply>): void {
    for (const { id, text, complete } of replies) {
      if (this.known.has(id)) continue;
      const taken = this.taken.get(id) ?? 0;
      const ready = sentencesReady(text, complete);
      const added = ready.slice(taken).map((sentence) => ({ replyId: id, text: sentence }));

      this.taken.set(id, Math.max(taken, ready.length));

      if (complete) this.known.add(id);
      if (this.interrupted) this.interrupted.rest.push(...added);
      else this.queue.push(...added);
    }

    void this.pump();
  }

  hear(heard: Heard): void {
    if (heard.ended) return this.userFinished(heard);
    if (!heard.speaking) return this.userLeft();
    if (heard.spokenMs < noticedMs) return;

    if (this.shown.speaking && !this.userHasFloor) {
      this.overlapped = true;
      const passing = this.ignorable(heard);

      this.options.speaker.soften(!passing);

      if (passing || !this.meant(heard)) return;
    }

    if (!this.userHasFloor) this.interrupt();
    this.userHasFloor = true;
    this.show({ hearing: heard.text });
  }

  close(): void {
    this.closed = true;
    this.turn += 1;
    this.options.speaker.close();
  }

  private meant({ text, spokenMs }: Heard): boolean {
    if (text === "") return spokenMs >= wordlessInterruptionMs;

    return isCommand(text) || wordsOf(text).length >= clearWords || spokenMs >= clearWordMs;
  }

  private ignorable({ text, noise, spokenMs }: Heard): boolean {
    if (text === "") return noise && spokenMs >= noiseKnownMs;
    if (isCommand(text)) return false;
    if (noise && wordsOf(text).length <= clearWords) return true;
    if (isHum(text) || soundsLikeEcho(text, this.recent)) return true;

    return !this.asking() && (isAcknowledgement(text) || repeatsAFewWords(text, this.recent));
  }

  private asking(): boolean {
    const left = [
      ...(this.current ? [this.current.sentence] : []),
      ...this.queue,
      ...(this.interrupted?.rest ?? []),
    ];

    const last = left.at(-1) ?? this.said.at(-1);

    return last !== undefined && left.length <= 2 && /[?？؟]["'”’»)]*$/u.test(last.text);
  }

  private userFinished(heard: Heard): void {
    const { text } = heard;
    const talkedOver = this.overlapped || this.shown.speaking || this.interrupted !== null;
    const passing = talkedOver ? this.ignorable(heard) : this.isNoise(heard);

    if (passing) return this.userLeft();
    if (!this.userHasFloor) this.interrupt();

    const lastHeard = this.interrupted?.heard ?? null;

    for (const id of this.taken.keys()) this.known.add(id);
    this.interrupted = null;
    this.release();
    this.options.say(text, { heard: lastHeard });
  }

  private isNoise({ text, noise }: Heard): boolean {
    return noise && !isCommand(text) && wordsOf(text).length <= clearWords;
  }

  private userLeft(): void {
    if (this.interrupted) {
      this.queue = [...this.interrupted.rest, ...this.queue];
      this.interrupted = null;
    }

    this.release();
  }

  private release(): void {
    this.userHasFloor = false;
    this.overlapped = false;
    this.options.speaker.soften(false);
    this.show({ hearing: null });
    void this.pump();
  }

  private interrupt(): void {
    const { current } = this;

    const rest = current ? [current.sentence, ...this.queue] : this.queue;
    const replyId = rest[0]?.replyId ?? this.taken.keys().find((id) => !this.known.has(id));

    if (replyId === undefined) return;
    const heard = [
      ...this.said.filter((sentence) => sentence.replyId === replyId).map(({ text }) => text),
      current ? beginningOf(current.sentence.text, current.progress()) : "",
    ]
      .filter(Boolean)
      .join(" ");

    this.interrupted = { heard: heard.slice(-heardTextLimit), rest: [...rest] };
    this.queue = [];
    this.current = null;
    this.turn += 1;
    this.options.speaker.stop();
    this.show({ speaking: false, fetching: false });
  }

  private show(change: Partial<TalkState>): void {
    const next = { ...this.shown, ...change };

    if (
      next.hearing === this.shown.hearing &&
      next.speaking === this.shown.speaking &&
      next.fetching === this.shown.fetching
    )
      return;

    this.shown = next;
    this.options.onChange(next);
  }

  private async pump(): Promise<void> {
    if (this.pumping || this.userHasFloor || this.closed) return;
    this.pumping = true;

    const { turn } = this;
    const { speaker } = this.options;
    const current = () => !this.closed && this.turn === turn;

    const prepare = (sentence: Sentence | undefined) => {
      if (!sentence) return null;
      const audio = this.options.speak(sentence.text).then((bytes) => speaker.decode(bytes));

      audio.catch(() => undefined);

      return { sentence, audio };
    };

    try {
      let next = prepare(this.queue[0]);

      this.show({ fetching: next !== null });

      while (next && current()) {
        const { sentence, audio } = next;
        const buffer = await audio;

        if (!current()) break;
        this.queue = this.queue.slice(1);
        this.recent = [...this.recent, sentence.text].slice(-echoMemory);

        const { finished, progress } = speaker.play(buffer);

        this.current = { sentence, progress };
        this.show({ speaking: true, fetching: false });
        next = prepare(this.queue[0]);
        await finished;

        if (!current()) break;
        this.said = [...this.said, sentence].slice(-saidMemory);
        this.current = null;
        next ??= prepare(this.queue[0]);
      }
    } catch (cause) {
      if (current()) {
        this.queue = [];
        this.current = null;
        this.options.onProblem(cause);
      }
    } finally {
      this.pumping = false;

      if (current()) this.show({ speaking: false, fetching: false });
      if (this.queue.length > 0) void this.pump();
    }
  }
}
