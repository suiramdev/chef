import { useSyncExternalStore } from "react";

import { type AppUpdate, desktop } from "../api";

const storageKey = "chef.dismissed-update";
const listeners = new Set<() => void>();
let current: AppUpdate | null = null;
let following = false;

function receive(update: AppUpdate) {
  current = update;

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  if (!following) {
    following = true;
    desktop.onAppUpdateChange(receive);
    void desktop.appUpdate().then((update) => {
      if (!current) receive(update);
    });
  }

  return () => {
    listeners.delete(listener);
  };
}

export function useAppUpdate(): AppUpdate | null {
  return useSyncExternalStore(subscribe, () => current);
}

export function updateDismissed(version: string): boolean {
  return localStorage.getItem(storageKey) === version;
}

export function dismissUpdate(version: string) {
  localStorage.setItem(storageKey, version);
}
