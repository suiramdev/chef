/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { MissionLayout, type MissionPane } from "@chef/domain";
import { Schema } from "effect";

import {
  closeTabAndEmptyPane,
  moveTabToPane,
  placePane,
  splitTab,
  visiblePaneIds,
} from "../src/renderer/pages/mission/model/workbench-layout";

const split: MissionLayout = {
  rootId: "split",
  panes: [
    { id: "thread", kind: "thread", repositoryId: null, sessionId: null },
    { id: "shell-1", kind: "terminal", repositoryId: "repo", sessionId: "session-1" },
    { id: "shell-2", kind: "terminal", repositoryId: "repo", sessionId: "session-2" },
  ],
  groups: [
    { id: "left", tabIds: ["thread"], activeTabId: "thread" },
    { id: "right", tabIds: ["shell-1"], activeTabId: "shell-1" },
  ],
  splits: [{ id: "split", orientation: "horizontal", first: "left", second: "right", ratio: 50 }],
};

describe("closeTabAndEmptyPane", () => {
  test("closes the pane when its last tab closes and keeps the tab reopenable", () => {
    expect(closeTabAndEmptyPane(split, "shell-1")).toEqual({
      ...split,
      rootId: "left",
      groups: [{ id: "left", tabIds: ["thread"], activeTabId: "thread" }],
      splits: [],
    });
  });

  test("selects the previous tab when the pane keeps other tabs", () => {
    const layout: MissionLayout = {
      ...split,
      groups: [
        { id: "left", tabIds: ["thread"], activeTabId: "thread" },
        { id: "right", tabIds: ["shell-1", "shell-2"], activeTabId: "shell-2" },
      ],
    };

    expect(closeTabAndEmptyPane(layout, "shell-2").groups).toEqual([
      { id: "left", tabIds: ["thread"], activeTabId: "thread" },
      { id: "right", tabIds: ["shell-1"], activeTabId: "shell-1" },
    ]);
  });

  test("keeps the only visible pane open with no tab selected", () => {
    const layout: MissionLayout = {
      rootId: "right",
      panes: split.panes,
      groups: [{ id: "right", tabIds: ["shell-1"], activeTabId: "shell-1" }],
      splits: [],
    };

    expect(closeTabAndEmptyPane(layout, "shell-1")).toEqual({
      ...layout,
      groups: [{ id: "right", tabIds: [], activeTabId: null }],
    });
  });

  test("ignores a tab that no pane shows", () => {
    expect(closeTabAndEmptyPane(split, "shell-2")).toBe(split);
  });
});

const isLayout = Schema.is(MissionLayout);

const pane = (id: string, kind: MissionPane["kind"] = "terminal"): MissionPane => ({
  id,
  kind,
  repositoryId: null,
  sessionId: null,
});

function twoPanes(): MissionLayout {
  return {
    rootId: "root",
    panes: [pane("chat", "thread"), pane("t1"), pane("t2"), pane("t3")],
    groups: [
      { id: "left", tabIds: ["chat", "t1", "t2"], activeTabId: "t1" },
      { id: "right", tabIds: ["t3"], activeTabId: "t3" },
    ],
    splits: [{ id: "root", orientation: "horizontal", first: "left", second: "right", ratio: 50 }],
  };
}

const group = (layout: MissionLayout, id: string) => layout.groups.find((item) => item.id === id);

describe("moveTabToPane", () => {
  test("moves a tab across panes, activates it, and repairs the source's active tab", () => {
    const next = moveTabToPane(twoPanes(), "t1", "right", 0);

    expect(group(next, "right")).toEqual({
      id: "right",
      tabIds: ["t1", "t3"],
      activeTabId: "t1",
    });

    expect(group(next, "left")).toEqual({
      id: "left",
      tabIds: ["chat", "t2"],
      activeTabId: "chat",
    });

    expect(next.splits).toEqual(twoPanes().splits);
    expect(isLayout(next)).toBe(true);
  });

  test("inserts at the strip slot and clamps past the end", () => {
    expect(group(moveTabToPane(twoPanes(), "t2", "right", 1), "right")!.tabIds).toEqual([
      "t3",
      "t2",
    ]);

    expect(group(moveTabToPane(twoPanes(), "t2", "right", 99), "right")!.tabIds).toEqual([
      "t3",
      "t2",
    ]);
  });

  test("removes the source pane once its last tab leaves", () => {
    const next = moveTabToPane(twoPanes(), "t3", "left", 1);

    expect(next.groups.map((item) => item.id)).toEqual(["left"]);
    expect(next.rootId).toBe("left");
    expect(next.splits).toEqual([]);
    expect(group(next, "left")!.tabIds).toEqual(["chat", "t3", "t1", "t2"]);
    expect(isLayout(next)).toBe(true);
  });

  test("leaves same-pane reorders to moveTab and ignores unknown ids", () => {
    const layout = twoPanes();

    expect(moveTabToPane(layout, "t1", "left", 0)).toBe(layout);
    expect(moveTabToPane(layout, "missing", "right", 0)).toBe(layout);
    expect(moveTabToPane(layout, "t1", "missing", 0)).toBe(layout);
  });
});

describe("splitTab", () => {
  test("creates a new pane holding only the tab at the target's edge", () => {
    const next = splitTab(twoPanes(), "t1", "right", "right", "new");

    expect(group(next, "new")).toEqual({ id: "new", tabIds: ["t1"], activeTabId: "t1" });
    expect(group(next, "left")).toEqual({
      id: "left",
      tabIds: ["chat", "t2"],
      activeTabId: "chat",
    });

    const split = next.splits.find((item) => item.first === "right" || item.second === "right")!;

    expect(split).toMatchObject({ orientation: "horizontal", first: "right", second: "new" });
    expect([...visiblePaneIds(next)].toSorted()).toEqual(["left", "new", "right"]);
    expect(isLayout(next)).toBe(true);
  });

  test("places before the target for left and above", () => {
    const left = splitTab(twoPanes(), "t1", "right", "left", "new");
    const above = splitTab(twoPanes(), "t1", "right", "above", "new");

    expect(left.splits.at(-1)).toMatchObject({
      orientation: "horizontal",
      first: "new",
      second: "right",
    });

    expect(above.splits.at(-1)).toMatchObject({
      orientation: "vertical",
      first: "new",
      second: "right",
    });
  });

  test("splits a pane's own tab onto its edge when other tabs remain", () => {
    const next = splitTab(twoPanes(), "t2", "left", "below", "new");

    expect(group(next, "left")!.tabIds).toEqual(["chat", "t1"]);
    expect(group(next, "new")!.tabIds).toEqual(["t2"]);
    expect(isLayout(next)).toBe(true);
  });

  test("dragging a pane's only tab onto its own edge does nothing", () => {
    const layout = twoPanes();

    expect(splitTab(layout, "t3", "right", "left", "new")).toBe(layout);
  });

  test("removes the emptied source pane after placing the new one", () => {
    const next = splitTab(twoPanes(), "t3", "left", "above", "new");

    expect(next.groups.map((item) => item.id).toSorted()).toEqual(["left", "new"]);
    expect(group(next, "new")!.tabIds).toEqual(["t3"]);
    expect(next.splits).toHaveLength(1);
    expect(next.splits[0]).toMatchObject({ orientation: "vertical", first: "new", second: "left" });
    expect(next.rootId).toBe(next.splits[0]!.id);
    expect(isLayout(next)).toBe(true);
  });

  test("refuses a new pane once 32 panes are visible", () => {
    let layout: MissionLayout = {
      rootId: "g0",
      panes: [pane("chat", "thread"), pane("t1")],
      groups: [{ id: "g0", tabIds: ["chat", "t1"], activeTabId: "chat" }],
      splits: [],
    };

    for (let index = 1; index < 31; index++) {
      const id = `g${index}`;
      layout = placePane(
        { ...layout, groups: [...layout.groups, { id, tabIds: [], activeTabId: null }] },
        id,
        null,
        "right",
      );
    }

    const atLimit = splitTab(layout, "t1", "g0", "right", "g31");

    expect(visiblePaneIds(atLimit).size).toBe(32);
    expect(isLayout(atLimit)).toBe(true);
    expect(splitTab(atLimit, "chat", "g0", "right", "g32")).toBe(atLimit);

    const moved = moveTabToPane(atLimit, "chat", "g5", 0);

    expect(group(moved, "g5")!.tabIds).toEqual(["chat"]);
    expect(isLayout(moved)).toBe(true);
  });
});
