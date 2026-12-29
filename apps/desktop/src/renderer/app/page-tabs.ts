import { create } from "zustand";

import { moveItem } from "../shared/lib/move-item";
import type { PageMatch } from "./router";

export type PageTab = { id: string; key: string; href: string; match: PageMatch };

type PageTabsState = {
  tabs: ReadonlyArray<PageTab>;
  activeId: string | null;
  recentIds: ReadonlyArray<string>;
  visit(page: Omit<PageTab, "id">, replacesTab?: string): void;
  close(ids: ReadonlyArray<string>): PageTab | undefined;
  move(id: string, toIndex: number): void;
  prune(keep: (tab: PageTab) => boolean): void;
};

const loadedConversations = 5;

const isConversation = ({ match }: PageTab) =>
  match.routeId === "/missions/$missionId" || match.routeId === "/agents/$agentId";

export function unloadedTabs(
  { tabs, recentIds }: Pick<PageTabsState, "tabs" | "recentIds">,
  keeps: (tabId: string) => boolean,
): ReadonlySet<string> {
  const conversations = new Set(tabs.filter(isConversation).map((tab) => tab.id));

  return new Set(
    recentIds
      .filter((id) => conversations.has(id))
      .slice(loadedConversations)
      .filter((id) => !keeps(id)),
  );
}

export const usePageTabsStore = create<PageTabsState>()((set, get) => ({
  tabs: [],
  activeId: null,
  recentIds: [],

  visit(page, replacesTab) {
    set(({ tabs, activeId, recentIds }) => {
      const shown = (id: string) => [id, ...recentIds.filter((recent) => recent !== id)];
      const existing = tabs.find((tab) => tab.key === page.key);
      const replaced = tabs.find((tab) => tab.id === replacesTab && tab.id !== existing?.id);

      if (existing)
        return {
          tabs: tabs.flatMap((tab) =>
            tab === replaced ? [] : tab === existing ? [{ ...existing, ...page }] : [tab],
          ),
          activeId: existing.id,
          recentIds: shown(existing.id),
        };

      const opened = { id: crypto.randomUUID(), ...page };

      if (replaced)
        return {
          tabs: tabs.map((tab) => (tab === replaced ? opened : tab)),
          activeId: opened.id,
          recentIds: shown(opened.id),
        };

      const active = tabs.findIndex((tab) => tab.id === activeId);

      return {
        tabs: tabs.toSpliced(active === -1 ? tabs.length : active + 1, 0, opened),
        activeId: opened.id,
        recentIds: shown(opened.id),
      };
    });
  },

  close(ids) {
    const { tabs, activeId, recentIds } = get();
    const closing = new Set(ids);
    const rest = tabs.filter((tab) => !closing.has(tab.id));

    if (rest.length === tabs.length || rest.length === 0) return undefined;
    const index = tabs.findIndex((tab) => tab.id === activeId);
    const next =
      activeId !== null && closing.has(activeId)
        ? (tabs.slice(index + 1).find((tab) => !closing.has(tab.id)) ?? rest.at(-1))
        : undefined;

    set({
      tabs: rest,
      activeId: next?.id ?? activeId,
      recentIds: recentIds.filter((id) => !closing.has(id)),
    });

    return next;
  },

  move(id, toIndex) {
    const { tabs } = get();
    const moved = moveItem(
      tabs,
      tabs.findIndex((tab) => tab.id === id),
      toIndex,
    );

    if (moved !== tabs) set({ tabs: moved });
  },

  prune(keep) {
    const { tabs, activeId, recentIds } = get();
    const kept = tabs.filter((tab) => tab.id === activeId || keep(tab));

    if (kept.length !== tabs.length)
      set({
        tabs: kept,
        recentIds: recentIds.filter((id) => kept.some((tab) => tab.id === id)),
      });
  },
}));
