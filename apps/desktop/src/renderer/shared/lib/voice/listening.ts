import type { Heard } from "@chef/protocol";

import type { Microphone } from "./microphone";

const everyMs = 80;
const largestTake = 10 * 16_000 * 2;

export type Listening = {
  finish(): Promise<Heard | null>;
  close(): void;
};

export function startListening({
  microphone,
  hear,
  onHeard,
  onProblem,
}: {
  microphone: Pick<Microphone, "take" | "close">;
  hear(audio: Uint8Array, finish: boolean): Promise<Heard>;
  onHeard(heard: Heard): void;
  onProblem(cause: unknown): void;
}): Listening {
  let waiting = new Uint8Array();
  let turn: Promise<void> | null = null;
  let closed = false;

  const collect = () => {
    const taken = microphone.take();
    const joined = new Uint8Array(waiting.length + taken.length);

    joined.set(waiting);
    joined.set(taken, waiting.length);

    waiting = joined.slice(largestTake);

    return joined.slice(0, largestTake);
  };

  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    microphone.close();
  };

  const timer = setInterval(() => {
    if (turn) return;
    const audio = collect();

    if (audio.length === 0) return;
    turn = hear(audio, false)
      .then(
        (heard) => {
          if (!closed) onHeard(heard);
        },
        (cause: unknown) => {
          if (closed) return;
          close();
          onProblem(cause);
        },
      )
      .finally(() => {
        turn = null;
      });
  }, everyMs);

  return {
    close,
    finish: async () => {
      if (closed) return null;
      clearInterval(timer);
      await turn;

      if (closed) return null;

      let audio = collect();

      close();

      while (waiting.length > 0) {
        onHeard(await hear(audio, false));
        audio = collect();
      }

      return hear(audio, true);
    },
  };
}
