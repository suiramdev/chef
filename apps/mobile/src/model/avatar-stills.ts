import type { AgentAvatarId } from "@chef/domain";
import { useEffect, useMemo, useSyncExternalStore } from "react";

let stills: Readonly<Partial<Record<AgentAvatarId, string>>> = {};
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
    stills = { ...stills, [avatar]: still };
    wanted.delete(avatar);
  }

  publish();
}

export function useAvatarStills(
  avatars: ReadonlyArray<AgentAvatarId>,
): Readonly<Partial<Record<AgentAvatarId, string>>> {
  const made = useSyncExternalStore(
    subscribe,
    () => stills,
    () => stills,
  );

  useEffect(() => {
    const missing = avatars.filter((avatar) => !stills[avatar] && !wanted.has(avatar));

    if (missing.length === 0) return;

    for (const avatar of missing) wanted.add(avatar);
    publish();
  }, [avatars]);

  return made;
}

export function useAvatarStill(avatar: AgentAvatarId): string | undefined {
  const avatars = useMemo(() => [avatar], [avatar]);

  return useAvatarStills(avatars)[avatar];
}

export function useWantedStills(): ReadonlyArray<AgentAvatarId> {
  return useSyncExternalStore(
    subscribe,
    () => queue,
    () => queue,
  );
}
