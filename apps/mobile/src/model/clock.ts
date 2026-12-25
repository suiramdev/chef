import { useSyncExternalStore } from "react";

const every = 30_000;
const listeners = new Set<() => void>();
let now = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);

  timer ??= setInterval(() => {
    now = Date.now();

    for (const told of listeners) told();
  }, every);

  return () => {
    listeners.delete(listener);

    if (listeners.size > 0 || !timer) return;
    clearInterval(timer);
    timer = null;
  };
}

const read = () => now;

export const useNow = (): number => useSyncExternalStore(subscribe, read, read);
