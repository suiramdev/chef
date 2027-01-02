import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { Schema } from "effect";

import { TurnThreadReply } from "./turn-messages";

export type FinishedChance = (speech: Float32Array) => Promise<number | null>;

export function openTurnModel(model: string): FinishedChance {
  const waiting = new Map<number, (chance: number | null) => void>();
  let lastId = 0;
  let broken = false;

  const thread = new Worker(new URL("./speech-turns.js", import.meta.url), {
    workerData: { model, runtime: fileURLToPath(new URL("./speech-turns.wasm", import.meta.url)) },
  });

  const stop = () => {
    broken = true;

    for (const settle of waiting.values()) settle(null);
    waiting.clear();
  };

  thread.unref();
  thread.on("error", stop);
  thread.on("exit", stop);
  thread.on("message", (message) => {
    const { id, chance } = Schema.decodeUnknownSync(TurnThreadReply)(message);

    waiting.get(id)?.(chance);
    waiting.delete(id);
  });

  return (speech) => {
    if (broken) return Promise.resolve(null);
    const { promise, resolve } = Promise.withResolvers<number | null>();
    const id = ++lastId;

    waiting.set(id, resolve);
    thread.postMessage({ id, speech });

    return promise;
  };
}
