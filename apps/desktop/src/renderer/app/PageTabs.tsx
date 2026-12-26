import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { IconClose } from "@pixilui/icons/react/close";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { DesktopStateContext, type DesktopView, serverOf, type ServerView } from "../shared/api";
import { PageTabContext, useTabReorder } from "../shared/model";
import { TabContextMenu } from "../shared/ui/tab-context-menu";
import { TabReorderStatus } from "../shared/ui/tab-reorder-status";
import { TabStrip } from "../shared/ui/tab-strip";
import { usePageTabsStore, type PageTab } from "./page-tabs";
import { PageIcon, pageKey, pageTitle, renderPage } from "./pages";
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

      return servers.some(
        (server) => server.info.id === serverOf(missionId) && server.snapshot === null,
      );
    };

    const agents = new Set(
      view.snapshot.bots.flatMap((bot) => (bot.archivedAt === null ? [bot.id] : [])),
    );

    usePageTabsStore
      .getState()
      .prune((tab) =>
        tab.match.routeId === "/missions/$missionId"
          ? keepsMission(tab.match.params.missionId)
          : tab.match.routeId === "/agents/$agentId"
            ? agents.has(tab.match.params.agentId)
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

  function show(tab: PageTab) {
    if (tab.id !== activeId) void router.navigate({ href: tab.href });
  }

  function close(closing: ReadonlyArray<PageTab>) {
    const next = usePageTabsStore.getState().close(closing.map((tab) => tab.id));

    if (next) void router.navigate({ href: next.href });
  }

  const pluginPageAt = usePluginPages();
  const titles = new Map(
    tabs.map((tab) => [tab.id, pageTitle(tab.match, view, servers, pluginPageAt)]),
  );

  const reorder = useTabReorder("application/x-chef-page-tab", (_, id, toIndex) =>
    usePageTabsStore.getState().move(id, toIndex),
  );

  const drag = reorder.bind(
    "pages",
    tabs.map((tab) => tab.id),
    (id) => titles.get(id) ?? "Tab",
  );

  return (
    <>
      <TabStrip label="Open pages" drop={drag.strip}>
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          const title = titles.get(tab.id)!;
          const handle = drag.handle(tab.id);

          return (
            <div
              key={tab.id}
              data-tab
              {...drag.item(tab.id)}
              className={`relative flex max-w-56 shrink-0 items-center rounded-md ${active ? "bg-muted text-foreground" : "text-muted-foreground"}`}
            >
              <TabContextMenu tabs={tabs} tab={tab} closable={tabs.length > 1} onClose={close}>
                <button
                  role="tab"
                  id={`page-tab-${tab.id}`}
                  aria-controls={`page-panel-${tab.id}`}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  type="button"
                  title={title}
                  className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-ring"
                  {...handle}
                  onClick={() => show(tab)}
                  onAuxClick={(event) => {
                    if (event.button === 1 && tabs.length > 1) close([tab]);
                  }}
                  onKeyDown={(event) => {
                    handle.onKeyDown(event);

                    if (
                      event.defaultPrevented ||
                      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
                    )
                      return;

                    event.preventDefault();
                    const next =
                      tabs[
                        event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? tabs.length - 1
                            : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                              tabs.length
                      ]!;

                    show(next);
                    requestAnimationFrame(() =>
                      document.getElementById(`page-tab-${next.id}`)?.focus(),
                    );
                  }}
                >
                  <PageIcon match={tab.match} />
                  <span className="truncate">{title}</span>
                </button>
              </TabContextMenu>
              {tabs.length > 1 && (
                <div data-tab-close className="absolute inset-y-0 right-0 flex items-center">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Close tab: ${title}`}
                    onClick={() => close([tab])}
                  >
                    <IconClose aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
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

const TabPanel = memo(function TabPanel({ tab, active }: { tab: PageTab; active: boolean }) {
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <ScrollArea
        role="tabpanel"
        id={`page-panel-${tab.id}`}
        aria-labelledby={`page-tab-${tab.id}`}
        className="min-h-0 flex-1"
      >
        <div className="flex h-full flex-col">
          <TabDesktopState active={active}>
            <PageTabContext.Provider value={tab.id}>
              {renderPage(tab.match)}
            </PageTabContext.Provider>
          </TabDesktopState>
        </div>
      </ScrollArea>
    </Activity>
  );
});

export function PageTabPanels() {
  const tabs = usePageTabsStore((state) => state.tabs);
  const activeId = usePageTabsStore((state) => state.activeId);

  return tabs.map((tab) => <TabPanel key={tab.id} tab={tab} active={tab.id === activeId} />);
}
