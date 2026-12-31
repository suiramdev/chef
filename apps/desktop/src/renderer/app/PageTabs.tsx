import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { DesktopStateContext, type DesktopView, serverOf, type ServerView } from "../shared/api";
import { PageTabContext, useKeptTabsStore, useTabReorder } from "../shared/model";
import { TabReorderStatus } from "../shared/ui/tab-reorder-status";
import { TabStrip } from "../shared/ui/tab-strip";
import { unloadedTabs, usePageTabsStore, type PageTab } from "./page-tabs";
import { PageIcon, pageKey, pageTitle, renderPage } from "./pages";
import { PageTabPanelView, PageTabView } from "./PageTabsView";
import { usePluginPages } from "./PluginPage";

export function usePageTabsSync(view: DesktopView, servers: ReadonlyArray<ServerView>) {
  const router = useRouter();
  // SAFETY: the tab follows the location as soon as its matches are committed, not `resolvedLocation`, which waits for the router's transition and starves while a visible transcript streams urgent updates; redirects never commit matches, so a redirected-away location opens no tab.
  const location = useRouterState({
    select: (state) => (state.isLoading ? undefined : state.location),
  });

  const activeId = usePageTabsStore((state) => state.activeId);
  const closesWhenArchived = useRef(new Set<string>());

  useLayoutEffect(() => {
    const match = router.state.matches.at(-1);

    if (!location || !match) return;
    usePageTabsStore
      .getState()
      .visit({ key: pageKey(match), href: location.href, match }, location.state.replacesTab);
  }, [router, location]);

  useEffect(() => {
    if (view.status !== "ready") return;
    const missions = new Map(
      [
        ...view.snapshot.missions,
        ...servers.flatMap((server) => server.snapshot?.missions ?? []),
      ].map((mission) => [mission.id, mission]),
    );

    for (const mission of missions.values())
      if (mission.archivedAt === null) closesWhenArchived.current.add(mission.id);

    const keepsMission = (missionId: string) => {
      const mission = missions.get(missionId);

      if (mission) return mission.archivedAt === null || !closesWhenArchived.current.has(missionId);

      return unknownServer(missionId);
    };

    const agents = new Set(
      [view.snapshot, ...servers.flatMap((server) => server.snapshot ?? [])].flatMap((snapshot) =>
        snapshot.bots.flatMap((bot) => (bot.archivedAt === null ? [bot.id] : [])),
      ),
    );

    const unknownServer = (id: string) =>
      servers.some((server) => server.info.id === serverOf(id) && server.snapshot === null);

    usePageTabsStore
      .getState()
      .prune((tab) =>
        tab.match.routeId === "/missions/$missionId"
          ? keepsMission(tab.match.params.missionId)
          : tab.match.routeId === "/agents/$agentId"
            ? agents.has(tab.match.params.agentId) || unknownServer(tab.match.params.agentId)
            : true,
      );

    const open = new Set(
      usePageTabsStore
        .getState()
        .tabs.flatMap((tab) =>
          tab.match.routeId === "/missions/$missionId" ? [tab.match.params.missionId] : [],
        ),
    );

    for (const mission of missions.values())
      if (mission.archivedAt !== null && !open.has(mission.id))
        closesWhenArchived.current.delete(mission.id);
  }, [view, servers, activeId]);
}

export function PageTabBar({
  view,
  servers,
}: {
  view: DesktopView;
  servers: ReadonlyArray<ServerView>;
}) {
  const router = useRouter();
  const tabs = usePageTabsStore((state) => state.tabs);
  const activeId = usePageTabsStore((state) => state.activeId);

  const ids = tabs.map((tab) => tab.id);

  function show(tabId: string) {
    const tab = tabs.find((open) => open.id === tabId);

    if (tab && tab.id !== activeId) void router.navigate({ href: tab.href });
  }

  function close(closing: ReadonlyArray<string>) {
    const next = usePageTabsStore.getState().close(closing);

    if (next) void router.navigate({ href: next.href });
  }

  const pluginPageAt = usePluginPages();
  const titles = new Map(
    tabs.map((tab) => [tab.id, pageTitle(tab.match, view, servers, pluginPageAt)]),
  );

  const reorder = useTabReorder("application/x-chef-page-tab", (_, id, toIndex) =>
    usePageTabsStore.getState().move(id, toIndex),
  );

  const drag = reorder.bind("pages", ids, (id) => titles.get(id) ?? "Tab");

  return (
    <>
      <TabStrip label="Open pages" drop={drag.strip}>
        {tabs.map((tab) => {
          const item = drag.item(tab.id);
          const handle = drag.handle(tab.id);

          return (
            <PageTabView
              key={tab.id}
              tabs={ids}
              tabId={tab.id}
              title={titles.get(tab.id)!}
              active={tab.id === activeId}
              icon={<PageIcon match={tab.match} />}
              dragging={item["data-dragging"]}
              drop={item["data-drop"]}
              draggable={handle.draggable}
              describedBy={handle["aria-describedby"]}
              onShow={show}
              onClose={close}
              onReorderKeyDown={handle.onKeyDown}
              onDragStart={handle.onDragStart}
              onDragEnd={handle.onDragEnd}
            />
          );
        })}
      </TabStrip>
      <TabReorderStatus reorder={reorder} label="Page tab movement" />
    </>
  );
}

// SAFETY: a hidden tab keeps the workspace state it had when it was last shown, so a snapshot re-renders only the visible page instead of every open tab; the tab catches up in the render that shows it.
function TabDesktopState({ active, children }: { active: boolean; children: ReactNode }) {
  const latest = useContext(DesktopStateContext);
  const [shown, setShown] = useState(latest);

  if (active && shown !== latest) setShown(latest);

  return (
    <DesktopStateContext.Provider value={active ? latest : shown}>
      {children}
    </DesktopStateContext.Provider>
  );
}

const TabPanel = memo(function TabPanel({
  tab,
  active,
  loaded,
}: {
  tab: PageTab;
  active: boolean;
  loaded: boolean;
}) {
  return (
    <PageTabPanelView tabId={tab.id} active={active}>
      {loaded && (
        <TabDesktopState active={active}>
          <PageTabContext.Provider value={tab.id}>{renderPage(tab.match)}</PageTabContext.Provider>
        </TabDesktopState>
      )}
    </PageTabPanelView>
  );
});

export function PageTabPanels() {
  const tabs = usePageTabsStore((state) => state.tabs);
  const activeId = usePageTabsStore((state) => state.activeId);
  const recentIds = usePageTabsStore((state) => state.recentIds);
  const kept = useKeptTabsStore((state) => state.kept);
  const unloaded = unloadedTabs({ tabs, recentIds }, (tabId) => kept.has(tabId));

  useEffect(() => {
    useKeptTabsStore.getState().closed(new Set(tabs.map((tab) => tab.id)));
  }, [tabs]);

  return tabs.map((tab) => (
    <TabPanel key={tab.id} tab={tab} active={tab.id === activeId} loaded={!unloaded.has(tab.id)} />
  ));
}
