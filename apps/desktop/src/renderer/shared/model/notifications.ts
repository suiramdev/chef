import { useSyncExternalStore } from "react";

const storageKey = "chef.notifications";

export function parseNotificationsEnabled(stored: string | null): boolean {
  return stored === "on";
}

const listeners = new Set<() => void>();
let current: boolean | undefined;

export function readNotificationsEnabled(): boolean {
  current ??= parseNotificationsEnabled(localStorage.getItem(storageKey));

  return current;
}

function writeNotificationsEnabled(next: boolean) {
  current = next;
  localStorage.setItem(storageKey, next ? "on" : "off");

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key !== storageKey) return;
    current = parseNotificationsEnabled(event.newValue);
    listener();
  };

  listeners.add(listener);
  window.addEventListener("storage", sync);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", sync);
  };
}

export function useNotificationSettings() {
  const enabled = useSyncExternalStore(subscribe, readNotificationsEnabled);

  return { enabled, setEnabled: writeNotificationsEnabled };
}
