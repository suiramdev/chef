import { create } from "zustand";

import type { PageMatch } from "./router";

export type PageTab = { id: string; key: string; href: string; match: PageMatch };

type PageTabsState = {
  tabs: ReadonlyArray<PageTab>;
  activeId: string | null;
  visit(page: Omit<PageTab, "id">, replacesTab?: string): void;
  close(ids: ReadonlyArray<string>): PageTab | undefined;
  move(id: string, toIndex: number): void;
  prune(keep: (tab: PageTab) => boolean): void;
};

export const usePageTabsStore = create<PageTabsState>()((set, get) => ({
  tabs: [],
  activeId: null,

  visit(page, replacesTab) {
    set(({ tabs, activeId }) => {
      const existing = tabs.find((tab) => tab.key === page.key);
      const replaced = tabs.find((tab) => tab.id === replacesTab && tab.id !== existing?.id);

      if (existing)
        return {
          tabs: tabs.flatMap((tab) =>
            tab === replaced ? [] : tab === existing ? [{ ...existing, ...page }] : [tab],
          ),
          activeId: existing.id,
        };

      const opened = { id: crypto.randomUUID(), ...page };

      if (replaced)
        return { tabs: tabs.map((tab) => (tab === replaced ? opened : tab)), activeId: opened.id };

      const active = tabs.findIndex((tab) => tab.id === activeId);

      return {
        tabs: tabs.toSpliced(active === -1 ? tabs.length : active + 1, 0, opened),
        activeId: opened.id,
      };
    });
  },

  close(ids) {
    const { tabs, activeId } = get();
    const closing = new Set(ids);
    const rest = tabs.filter((tab) => !closing.has(tab.id));

    if (rest.length === tabs.length || rest.length === 0) return undefined;
    const index = tabs.findIndex((tab) => tab.id === activeId);
    const next =
      activeId !== null && closing.has(activeId)
        ? (tabs.slice(index + 1).find((tab) => !closing.has(tab.id)) ?? rest.at(-1))
        : undefined;

    set({ tabs: rest, activeId: next?.id ?? activeId });

    return next;
  },

  move(id, toIndex) {
    const { tabs } = get();
    const index = tabs.findIndex((tab) => tab.id === id);
    const target = Math.max(0, Math.min(toIndex, tabs.length - 1));

    if (index === -1 || index === target) return;
    set({ tabs: tabs.toSpliced(index, 1).toSpliced(target, 0, tabs[index]!) });
  },

  prune(keep) {
    const { tabs, activeId } = get();
    const kept = tabs.filter((tab) => tab.id === activeId || keep(tab));

    if (kept.length !== tabs.length) set({ tabs: kept });
  },
}));
