import type { AgentAvatarId } from "@chef/domain";
import { useEffect, useSyncExternalStore } from "react";

const stills = new Map<AgentAvatarId, string>();
const wanted = new Set<AgentAvatarId>();
const listeners = new Set<() => void>();
let queue: ReadonlyArray<AgentAvatarId> = [];

function publish() {
  queue = [...wanted];

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

export function keepStills(made: Readonly<Record<string, string>>): void {
  for (const avatar of Array.from(wanted)) {
    const still = made[avatar];

    if (!still) continue;
    stills.set(avatar, still);
    wanted.delete(avatar);
  }

  publish();
}

export function useFeltStill(avatar: AgentAvatarId): string | undefined {
  const still = useSyncExternalStore(
    subscribe,
    () => stills.get(avatar),
    () => undefined,
  );

  useEffect(() => {
    if (stills.has(avatar) || wanted.has(avatar)) return;
    wanted.add(avatar);
    publish();
  }, [avatar]);

  return still;
}

export function useWantedStills(): ReadonlyArray<AgentAvatarId> {
  return useSyncExternalStore(
    subscribe,
    () => queue,
    () => queue,
  );
}
