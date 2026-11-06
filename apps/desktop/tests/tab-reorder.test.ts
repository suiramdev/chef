/// <reference types="bun-types" />

import { beforeEach, describe, expect, test } from "bun:test";

import type { MissionLayout } from "@chef/domain";

import { usePageTabsStore, type PageTab } from "../src/renderer/app/page-tabs";
import { moveTab } from "../src/renderer/pages/mission/model/workbench-layout";

// SAFETY: the store only keeps the match; visiting and moving tabs never read it.
const page = (key: string) => ({ key, href: `#/${key}`, match: {} as PageTab["match"] });

const keys = () => usePageTabsStore.getState().tabs.map((tab) => tab.key);
const idOf = (key: string) => usePageTabsStore.getState().tabs.find((tab) => tab.key === key)!.id;

describe("page tab move", () => {
  beforeEach(() => {
    usePageTabsStore.setState({ tabs: [], activeId: null });
    const { visit } = usePageTabsStore.getState();
    visit(page("a"));
    visit(page("b"));
    visit(page("c"));
    visit(page("a"));
  });

  test("moves a tab to the given slot without changing the active tab", () => {
    const active = usePageTabsStore.getState().activeId;
    usePageTabsStore.getState().move(idOf("a"), 2);

    expect(keys()).toEqual(["b", "c", "a"]);
    expect(usePageTabsStore.getState().activeId).toBe(active);

    usePageTabsStore.getState().move(idOf("c"), 0);

    expect(keys()).toEqual(["c", "b", "a"]);
  });

  test("clamps out-of-range slots and ignores unknown tabs", () => {
    usePageTabsStore.getState().move(idOf("c"), 99);

    expect(keys()).toEqual(["a", "b", "c"]);

    usePageTabsStore.getState().move(idOf("b"), -5);

    expect(keys()).toEqual(["b", "a", "c"]);

    usePageTabsStore.getState().move("missing", 0);

    expect(keys()).toEqual(["b", "a", "c"]);
  });

  test("keeps the order when switching tabs", () => {
    usePageTabsStore.getState().move(idOf("a"), 2);
    usePageTabsStore.getState().visit(page("c"));

    expect(keys()).toEqual(["b", "c", "a"]);
  });
});

describe("mission layout tab move", () => {
  const layout: MissionLayout = {
    rootId: "left",
    splits: [],
    panes: [],
    groups: [
      { id: "left", tabIds: ["thread", "terminal", "changes"], activeTabId: "terminal" },
      { id: "right", tabIds: ["pull-request"], activeTabId: "pull-request" },
    ],
  };

  test("reorders only the owning group and keeps its active tab", () => {
    const next = moveTab(layout, "left", "thread", 2);

    expect(next.groups).toEqual([
      { id: "left", tabIds: ["terminal", "changes", "thread"], activeTabId: "terminal" },
      layout.groups[1]!,
    ]);

    expect(moveTab(next, "left", "changes", 0).groups[0]!.tabIds).toEqual([
      "changes",
      "terminal",
      "thread",
    ]);
  });

  test("returns the same layout for no-op or foreign moves", () => {
    expect(moveTab(layout, "left", "terminal", 1)).toBe(layout);
    expect(moveTab(layout, "left", "pull-request", 0)).toBe(layout);
    expect(moveTab(layout, "missing", "thread", 1)).toBe(layout);
  });
});
