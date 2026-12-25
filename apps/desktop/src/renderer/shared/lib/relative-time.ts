import { useSyncExternalStore } from "react";

const minute = 60_000;

let now = Date.now();
let timer: number | undefined;
const listeners = new Set<() => void>();

function tick() {
  now = Date.now();

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  if (!timer) {
    now = Date.now();
    timer = window.setInterval(tick, minute);
  }

  return () => {
    listeners.delete(listener);

    if (listeners.size > 0) return;
    window.clearInterval(timer);
    timer = undefined;
  };
}

function getNow() {
  return now;
}

export function useMinuteClock(): number {
  return useSyncExternalStore(subscribe, getNow);
}
