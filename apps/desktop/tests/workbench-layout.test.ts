/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { MissionLayout } from "@chef/domain";

import { closeTabAndEmptyPane } from "../src/renderer/pages/mission/model/workbench-layout";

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
