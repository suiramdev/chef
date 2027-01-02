import { useSyncExternalStore } from "react";

export function storedSwitch(storageKey: string) {
  const listeners = new Set<() => void>();
  let current: boolean | undefined;

  const read = (): boolean => {
    current ??= localStorage.getItem(storageKey) === "on";

    return current;
  };

  const write = (next: boolean) => {
    current = next;
    localStorage.setItem(storageKey, next ? "on" : "off");

    for (const listener of listeners) listener();
  };

  const subscribe = (listener: () => void) => {
    const sync = (event: StorageEvent) => {
      if (event.key !== storageKey) return;
      current = event.newValue === "on";
      listener();
    };

    listeners.add(listener);
    window.addEventListener("storage", sync);

    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", sync);
    };
  };

  return function useStoredSwitch() {
    const enabled = useSyncExternalStore(subscribe, read);

    return { enabled, setEnabled: write };
  };
}
