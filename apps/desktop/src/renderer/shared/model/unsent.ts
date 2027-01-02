import { type Dispatch, type SetStateAction, useCallback, useSyncExternalStore } from "react";

import { usePageTab } from "./page-tab";

const unsent = new Map<string, unknown>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function useUnsent<Value>(
  name: string,
  initial: Value,
): [Value, Dispatch<SetStateAction<Value>>] {
  const key = `${usePageTab() ?? "window"}:${name}`;
  // SAFETY: a key is only ever written by the hook that reads it, with the same type.
  const read = useCallback(() => (unsent.get(key) ?? initial) as Value, [key, initial]);
  const value = useSyncExternalStore(subscribe, read);

  const setValue = useCallback(
    (action: SetStateAction<Value>) => {
      const next = action instanceof Function ? action(read()) : action;

      if (next === initial) unsent.delete(key);
      else unsent.set(key, next);

      for (const listener of listeners) listener();
    },
    [key, initial, read],
  );

  return [value, setValue];
}
