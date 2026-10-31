import type { ThreadLayout, ThreadPane, ThreadSplit } from "@chef/domain";

export type PanePlacement = "left" | "right" | "above" | "below";

export function visiblePaneIds(layout: ThreadLayout): ReadonlySet<string> {
  const visible = new Set<string>();
  const splits = new Map(layout.splits.map((split) => [split.id, split]));
  const visit = (id: string) => {
    const split = splits.get(id);

    if (split) {
      visit(split.first);
      visit(split.second);
    } else visible.add(id);
  };

  if (layout.rootId) visit(layout.rootId);
  return visible;
}

export function closePane(layout: ThreadLayout, paneId: string): ThreadLayout {
  if (layout.rootId === paneId) return { ...layout, rootId: null };
  const parent = layout.splits.find((split) => split.first === paneId || split.second === paneId);

  if (!parent) return layout;
  const sibling = parent.first === paneId ? parent.second : parent.first;

  return {
    ...layout,
    rootId: layout.rootId === parent.id ? sibling : layout.rootId,
    splits: layout.splits
      .filter((split) => split.id !== parent.id)
      .map((split) => ({
        ...split,
        first: split.first === parent.id ? sibling : split.first,
        second: split.second === parent.id ? sibling : split.second,
      })),
  };
}

export function placePane(
  input: ThreadLayout,
  paneId: string,
  targetId: string | null,
  placement: PanePlacement,
): ThreadLayout {
  if (paneId === targetId) return input;
  const layout = closePane(input, paneId);
  const target = targetId ?? layout.rootId;

  if (!target) return { ...layout, rootId: paneId };
  const before = placement === "left" || placement === "above";
  const split: ThreadSplit = {
    id: crypto.randomUUID(),
    orientation: placement === "left" || placement === "right" ? "horizontal" : "vertical",
    first: before ? paneId : target,
    second: before ? target : paneId,
    ratio: 50,
  };

  return {
    ...layout,
    rootId: layout.rootId === target ? split.id : layout.rootId,
    splits: [
      ...layout.splits.map((node) => ({
        ...node,
        first: node.first === target ? split.id : node.first,
        second: node.second === target ? split.id : node.second,
      })),
      split,
    ],
  };
}

export function paneTitle(
  pane: ThreadPane,
  panes: ThreadLayout["panes"],
  pullRequestTitle = "Pull request",
): string {
  if (pane.kind === "chat") return "Chat";
  if (pane.kind === "pull-request") return pullRequestTitle;
  const number =
    panes.filter((item) => item.kind === pane.kind).findIndex((item) => item.id === pane.id) + 1;

  return `${pane.kind === "terminal" ? "Terminal" : "Changes"} ${number}`;
}

export function groupTitle(layout: ThreadLayout, id: string, pullRequestTitle?: string): string {
  const group = layout.groups.find((item) => item.id === id);
  const tab = layout.panes.find((item) => item.id === group?.activeTabId);

  return tab ? paneTitle(tab, layout.panes, pullRequestTitle) : "New tab";
}

export function moveTab(
  layout: ThreadLayout,
  groupId: string,
  tabId: string,
  toIndex: number,
): ThreadLayout {
  const group = layout.groups.find((item) => item.id === groupId);
  const index = group?.tabIds.indexOf(tabId) ?? -1;

  if (!group || index === -1) return layout;
  const target = Math.max(0, Math.min(toIndex, group.tabIds.length - 1));

  if (target === index) return layout;
  const tabIds = group.tabIds.toSpliced(index, 1).toSpliced(target, 0, tabId);

  return {
    ...layout,
    groups: layout.groups.map((item) => (item.id === groupId ? { ...item, tabIds } : item)),
  };
}
