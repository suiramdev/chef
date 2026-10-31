import { IconCrossSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossSmall";
import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { Activity, useEffect, useLayoutEffect } from "react";

import type { DesktopView } from "../shared/api";
import { PageTabContext, useTabReorder } from "../shared/model";
import { TabContextMenu } from "../shared/ui/tab-context-menu";
import { TabStrip } from "../shared/ui/tab-strip";
import { usePageTabsStore, type PageTab } from "./page-tabs";
import { PageIcon, pageKey, pageTitle, renderPage } from "./pages";

export function usePageTabsSync(view: DesktopView) {
  const router = useRouter();
  const location = useRouterState({ select: (state) => state.resolvedLocation });
  const activeId = usePageTabsStore((state) => state.activeId);

  useLayoutEffect(() => {
    const match = router.state.matches.at(-1);

    if (!location || !match) return;
    usePageTabsStore
      .getState()
      .visit({ key: pageKey(match), href: location.href, match }, location.state.replacesTab);
  }, [router, location]);

  useEffect(() => {
    if (view.status !== "ready") return;
    const threads = new Set(
      view.snapshot.threads.flatMap((thread) => (thread.archivedAt === null ? [thread.id] : [])),
    );

    usePageTabsStore
      .getState()
      .prune(
        (tab) =>
          tab.match.routeId !== "/threads/$threadId" || threads.has(tab.match.params.threadId),
      );
  }, [view, activeId]);
}

export function PageTabBar({ view }: { view: DesktopView }) {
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

  const titles = new Map(tabs.map((tab) => [tab.id, pageTitle(tab.match, view)]));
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
                    <IconCrossSmall aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </TabStrip>
      <p id={reorder.instructionsId} className="sr-only">
        Drag to reorder, or press Alt+Shift+Left or Right to move this tab.
      </p>
      <p role="status" aria-label="Page tab movement" className="sr-only">
        {reorder.announcement}
      </p>
    </>
  );
}

export function PageTabPanels() {
  const tabs = usePageTabsStore((state) => state.tabs);
  const activeId = usePageTabsStore((state) => state.activeId);

  return tabs.map((tab) => (
    <Activity key={tab.id} mode={tab.id === activeId ? "visible" : "hidden"}>
      <ScrollArea
        role="tabpanel"
        id={`page-panel-${tab.id}`}
        aria-labelledby={`page-tab-${tab.id}`}
        className="min-h-0 flex-1"
      >
        <div className="flex h-full flex-col">
          <PageTabContext.Provider value={tab.id}>{renderPage(tab.match)}</PageTabContext.Provider>
        </div>
      </ScrollArea>
    </Activity>
  ));
}
