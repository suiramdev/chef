import { create } from "zustand";

import { serverOf } from "../api";

type PendingMissionDeletionsState = {
  readonly pending: ReadonlyMap<string, symbol>;
  beginDeletion(missionIds: ReadonlyArray<string>): symbol;
  revertDeletion(missionIds: ReadonlyArray<string>, token: symbol): void;
  reconcileServer(serverId: string, presentMissionIds: ReadonlySet<string>): void;
};

export const usePendingMissionDeletionsStore = create<PendingMissionDeletionsState>((set) => ({
  pending: new Map(),
  beginDeletion(missionIds) {
    const token = Symbol();

    if (missionIds.length === 0) return token;

    set((state) => {
      const pending = new Map(state.pending);

      for (const missionId of missionIds) pending.set(missionId, token);

      return { pending };
    });

    return token;
  },
  revertDeletion(missionIds, token) {
    if (missionIds.length === 0) return;

    set((state) => {
      let changed = false;
      const pending = new Map(state.pending);

      for (const missionId of missionIds) {
        if (pending.get(missionId) !== token) continue;
        pending.delete(missionId);
        changed = true;
      }

      return changed ? { pending } : state;
    });
  },
  reconcileServer(serverId, presentMissionIds) {
    set((state) => {
      if (state.pending.size === 0) return state;
      let changed = false;
      const pending = new Map(state.pending);

      for (const missionId of pending.keys()) {
        if (serverOf(missionId) !== serverId || presentMissionIds.has(missionId)) continue;
        pending.delete(missionId);
        changed = true;
      }

      return changed ? { pending } : state;
    });
  },
}));

export function withoutPendingDeletions<
  T extends { readonly missions: ReadonlyArray<{ readonly id: string }> },
>(snapshot: T, pending: ReadonlyMap<string, symbol>): T {
  if (pending.size === 0 || !snapshot.missions.some((mission) => pending.has(mission.id)))
    return snapshot;

  return {
    ...snapshot,
    missions: snapshot.missions.filter((mission) => !pending.has(mission.id)),
  };
}
