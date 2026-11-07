import { useSyncExternalStore } from "react";

export type ArchiveAction = "mission" | "project";

const storageKey: Record<ArchiveAction, string> = {
  mission: "chef.confirm-archive-mission",
  project: "chef.confirm-archive-project",
};

const actions: readonly ArchiveAction[] = ["mission", "project"];

export function parseArchiveConfirmEnabled(stored: string | null): boolean {
  return stored !== "off";
}

const listeners = new Set<() => void>();
const current: Partial<Record<ArchiveAction, boolean>> = {};

export function readArchiveConfirmEnabled(action: ArchiveAction): boolean {
  current[action] ??= parseArchiveConfirmEnabled(localStorage.getItem(storageKey[action]));

  return current[action];
}

function writeArchiveConfirmEnabled(action: ArchiveAction, enabled: boolean) {
  current[action] = enabled;
  localStorage.setItem(storageKey[action], enabled ? "on" : "off");

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  const sync = (event: StorageEvent) => {
    const action = actions.find((key) => storageKey[key] === event.key);

    if (!action) return;
    current[action] = parseArchiveConfirmEnabled(event.newValue);
    listener();
  };

  listeners.add(listener);
  window.addEventListener("storage", sync);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", sync);
  };
}

export function useArchiveConfirmation(action: ArchiveAction) {
  const enabled = useSyncExternalStore(subscribe, () => readArchiveConfirmEnabled(action));

  return { enabled, setEnabled: (next: boolean) => writeArchiveConfirmEnabled(action, next) };
}
