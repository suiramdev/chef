import { Option, Schema } from "effect";
import { useSyncExternalStore } from "react";

import { readSecret, writeSecret } from "../lib/secure-storage";

const key = "chef.preferences.v1";

const Preferences = Schema.Struct({
  appearance: Schema.Literals(["system", "light", "dark"]),
  notifyApprovals: Schema.Boolean,
  notifyFinished: Schema.Boolean,
  notifyPullRequests: Schema.Boolean,
  sounds: Schema.Boolean,
  mutedServers: Schema.Array(Schema.String),
  grouping: Schema.Literals(["project", "activity", "status", "pull-request"]),
  settingsServer: Schema.NullOr(Schema.String),
  destination: Schema.NullOr(
    Schema.Struct({ server: Schema.String, project: Schema.NullOr(Schema.String) }),
  ),
  dismissedWorkDone: Schema.optional(Schema.Array(Schema.String)),
});

export type Preferences = typeof Preferences.Type;

const defaults: Preferences = {
  appearance: "system",
  notifyApprovals: true,
  notifyFinished: true,
  notifyPullRequests: true,
  sounds: true,
  mutedServers: [],
  grouping: "project",
  settingsServer: null,
  destination: null,
};

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Preferences));
const listeners = new Set<() => void>();
let current = defaults;

function publish(next: Preferences) {
  current = next;

  for (const listener of listeners) listener();
}

export async function loadPreferences(): Promise<void> {
  publish(Option.getOrElse(decode(await readSecret(key)), () => defaults));
}

export function setPreferences(change: Partial<Preferences>): void {
  publish({ ...current, ...change });
  void writeSecret(key, JSON.stringify(current));
}

export const preferences = (): Preferences => current;

export function usePreferences(): Preferences {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    preferences,
    preferences,
  );
}
