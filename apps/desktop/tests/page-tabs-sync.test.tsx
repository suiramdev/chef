/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

beforeAll(() => {
  GlobalRegistrator.register();
  // SAFETY: the renderer's API module reads the Electron preload bridge at import; the hook under test never calls it.
  Object.assign(window, { chef: new Proxy({}, { get: () => () => () => {} }) });
});

afterAll(() => GlobalRegistrator.unregister());

// SAFETY: a page whose every render costs more than the gap between its regular-priority updates, like a visible transcript streaming chunks, keeps React busy with urgent work; the router's own transition then never runs. Each chunk is queued from the previous commit's effect, so a regular update is always pending when React picks its next lane.
async function streamingPage() {
  const { useEffect, useState } = await import("react");

  return function Streaming() {
    const [chunk, setChunk] = useState(0);
    const started = performance.now();

    while (performance.now() - started < 20);

    useEffect(() => setChunk(chunk + 1), [chunk]);

    return <p>{chunk}</p>;
  };
}

test("the active tab follows navigation while a page streams urgent updates", async () => {
  const { createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const {
    Outlet,
    RouterProvider,
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
  } = await import("@tanstack/react-router");

  const { usePageTabsSync } = await import("../src/renderer/app/PageTabs");
  const { usePageTabsStore } = await import("../src/renderer/app/page-tabs");
  const Streaming = await streamingPage();

  function Root() {
    usePageTabsSync({ status: "loading" });
    const opened = usePageTabsStore((state) => state.activeId !== null);

    return (
      <>
        {opened && <Streaming />}
        <Outlet />
      </>
    );
  }

  const rootRoute = createRootRoute({ component: Root });
  const router = createRouter({
    origin: "http://localhost",
    history: createMemoryHistory({ initialEntries: ["/first"] }),
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/first", component: () => "first" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/second", component: () => "second" }),
    ]),
  });

  const activeKey = () => {
    const { tabs, activeId } = usePageTabsStore.getState();

    return tabs.find((tab) => tab.id === activeId)?.key;
  };

  const until = async (condition: () => boolean, timeout: number) => {
    const deadline = performance.now() + timeout;

    while (!condition() && performance.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 10));
  };

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  root.render(createElement(RouterProvider, { router }));

  try {
    await until(() => activeKey() === "page:/first", 2000);

    expect(activeKey()).toBe("page:/first");

    void router.navigate({ href: "/second" });
    // SAFETY: React expires a starved transition after 5 s, so the bound stays well under it.
    await until(() => activeKey() === "page:/second", 2000);

    expect(activeKey()).toBe("page:/second");
  } finally {
    root.unmount();
    container.remove();
    // SAFETY: React's scheduler finishes its queued task on the next macrotask; the DOM globals must outlive it.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
});
