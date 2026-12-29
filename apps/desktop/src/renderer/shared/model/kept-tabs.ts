import { useEffect } from "react";
import { create } from "zustand";

import { usePageTab } from "./page-tab";

type KeptTabsState = {
  kept: ReadonlyMap<string, ReadonlySet<string>>;
  reported(tabId: string, reason: string, keeps: boolean): void;
  closed(open: ReadonlySet<string>): void;
};

export const useKeptTabsStore = create<KeptTabsState>()((set) => ({
  kept: new Map(),

  reported(tabId, reason, keeps) {
    set((state) => {
      const reasons = state.kept.get(tabId);

      if ((reasons?.has(reason) ?? false) === keeps) return state;
      const next = new Set(reasons);

      if (keeps) next.add(reason);
      else next.delete(reason);

      const kept = new Map(state.kept);

      if (next.size > 0) kept.set(tabId, next);
      else kept.delete(tabId);

      return { kept };
    });
  },

  closed(open) {
    set((state) =>
      [...state.kept.keys()].every((tabId) => open.has(tabId))
        ? state
        : { kept: new Map([...state.kept].filter(([tabId]) => open.has(tabId))) },
    );
  },
}));

export function useKeepsTab(reason: string, keeps: boolean): void {
  const tabId = usePageTab();

  useEffect(() => {
    if (tabId !== null) useKeptTabsStore.getState().reported(tabId, reason, keeps);
  }, [tabId, reason, keeps]);
}
