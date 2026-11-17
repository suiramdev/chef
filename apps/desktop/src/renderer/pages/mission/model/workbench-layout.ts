import type { MissionLayout, MissionPane, MissionSplit } from "@chef/domain";

import { moveItem } from "../../../shared/lib/move-item";

export type PanePlacement = "left" | "right" | "above" | "below";

export function visiblePaneIds(layout: MissionLayout): ReadonlySet<string> {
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

export function closePane(layout: MissionLayout, paneId: string): MissionLayout {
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

export function closeTabs(
  layout: MissionLayout,
  groupId: string,
  closing: ReadonlyArray<string>,
): MissionLayout {
  const closed = new Set(closing);

  return {
    ...layout,
    groups: layout.groups.map((group) => {
      if (group.id !== groupId) return group;
      const tabIds = group.tabIds.filter((id) => !closed.has(id));
      const before = group.tabIds
        .slice(0, group.activeTabId ? group.tabIds.indexOf(group.activeTabId) : 0)
        .filter((id) => !closed.has(id));

      return {
        ...group,
        tabIds,
        activeTabId:
          group.activeTabId && closed.has(group.activeTabId)
            ? (before.at(-1) ?? tabIds[0] ?? null)
            : group.activeTabId,
      };
    }),
  };
}

export function closeTabAndEmptyPane(layout: MissionLayout, tabId: string): MissionLayout {
  const owner = layout.groups.find((group) => group.tabIds.includes(tabId));

  if (!owner) return layout;
  if (owner.tabIds.length > 1 || layout.rootId === owner.id)
    return closeTabs(layout, owner.id, [tabId]);

  const next = closePane(layout, owner.id);

  return { ...next, groups: next.groups.filter((group) => group.id !== owner.id) };
}

export function placePane(
  input: MissionLayout,
  paneId: string,
  targetId: string | null,
  placement: PanePlacement,
): MissionLayout {
  if (paneId === targetId) return input;
  const layout = closePane(input, paneId);
  const target = targetId ?? layout.rootId;

  if (!target) return { ...layout, rootId: paneId };
  const before = placement === "left" || placement === "above";
  const split: MissionSplit = {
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

export interface PaneTitles {
  readonly pullRequest?: string;
  readonly thread?: (pane: MissionPane) => string | null;
}

export function paneTitle(
  pane: MissionPane,
  panes: MissionLayout["panes"],
  titles: PaneTitles = {},
): string {
  if (pane.kind === "pull-request") return titles.pullRequest ?? "Pull request";
  const siblings = panes.filter((item) => item.kind === pane.kind);
  const number = siblings.findIndex((item) => item.id === pane.id) + 1;

  if (pane.kind === "thread")
    return titles.thread?.(pane) ?? (siblings.length > 1 ? `Thread ${number}` : "Thread");

  return `${pane.kind === "terminal" ? "Terminal" : "Changes"} ${number}`;
}

export function groupTitle(layout: MissionLayout, id: string, titles?: PaneTitles): string {
  const group = layout.groups.find((item) => item.id === id);
  const tab = layout.panes.find((item) => item.id === group?.activeTabId);

  return tab ? paneTitle(tab, layout.panes, titles) : "New tab";
}

export function moveTab(
  layout: MissionLayout,
  groupId: string,
  tabId: string,
  toIndex: number,
): MissionLayout {
  const group = layout.groups.find((item) => item.id === groupId);

  if (!group) return layout;
  const tabIds = moveItem(group.tabIds, group.tabIds.indexOf(tabId), toIndex);

  if (tabIds === group.tabIds) return layout;

  return {
    ...layout,
    groups: layout.groups.map((item) => (item.id === groupId ? { ...item, tabIds } : item)),
  };
}

export const maxVisiblePanes = 32;

function withoutTab(layout: MissionLayout, tabId: string): MissionLayout {
  const owner = layout.groups.find((group) => group.tabIds.includes(tabId));

  return owner ? closeTabs(layout, owner.id, [tabId]) : layout;
}

function removeIfEmpty(layout: MissionLayout, groupId: string): MissionLayout {
  const group = layout.groups.find((item) => item.id === groupId);

  if (!group || group.tabIds.length > 0) return layout;
  const next = closePane(layout, groupId);

  return { ...next, groups: next.groups.filter((item) => item.id !== groupId) };
}

export function moveTabToPane(
  layout: MissionLayout,
  tabId: string,
  targetGroupId: string,
  index: number,
): MissionLayout {
  const source = layout.groups.find((group) => group.tabIds.includes(tabId));
  const target = layout.groups.find((group) => group.id === targetGroupId);

  if (!source || !target || source.id === target.id) return layout;
  const slot = Math.min(Math.max(0, index), target.tabIds.length);
  const removed = withoutTab(layout, tabId);
  const moved: MissionLayout = {
    ...removed,
    groups: removed.groups.map((group) =>
      group.id === targetGroupId
        ? { ...group, tabIds: group.tabIds.toSpliced(slot, 0, tabId), activeTabId: tabId }
        : group,
    ),
  };

  return removeIfEmpty(moved, source.id);
}

export function splitTab(
  layout: MissionLayout,
  tabId: string,
  targetGroupId: string,
  placement: PanePlacement,
  groupId: string = crypto.randomUUID(),
): MissionLayout {
  const source = layout.groups.find((group) => group.tabIds.includes(tabId));
  const visible = visiblePaneIds(layout);

  if (!source || !visible.has(targetGroupId) || visible.size >= maxVisiblePanes) return layout;
  if (source.id === targetGroupId && source.tabIds.length === 1) return layout;
  const removed = withoutTab(layout, tabId);
  const placed = placePane(
    {
      ...removed,
      groups: [
        ...removed.groups.filter((group) => visible.has(group.id)),
        { id: groupId, tabIds: [tabId], activeTabId: tabId },
      ],
    },
    groupId,
    targetGroupId,
    placement,
  );

  return removeIfEmpty(placed, source.id);
}
