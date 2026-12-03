import { IconArrowBoxRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowBoxRight";
import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconChatBubble7 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChatBubble7";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconCrossSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossSmall";
import { IconDifferenceModified } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDifferenceModified";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconDotGrid2x3 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid2x3";
import { IconLayoutColumn } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLayoutColumn";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import {
  isThreadUnread,
  paneThreadId,
  type DiffSession,
  type Project,
  type Session,
  type TerminalSession,
  type Mission,
  type MissionLayout,
  type MissionPane,
  type MissionSplit,
} from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@chef/ui/components/resizable";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Link } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { desktop, userMessage, useDesktopState } from "../../../shared/api";
import { forgeCopy } from "../../../shared/lib/forge-copy";
import { usePullRequestStore, useTabReorder } from "../../../shared/model";
import { RenameDialog } from "../../../shared/ui/rename-dialog";
import { TabContextMenu } from "../../../shared/ui/tab-context-menu";
import { TabReorderStatus } from "../../../shared/ui/tab-reorder-status";
import { TabStrip } from "../../../shared/ui/tab-strip";
import { useMissionPrompt } from "../model/use-mission-prompt";
import { missionForge } from "../model/use-mission-pull-requests";
import { usePaneDrag } from "../model/use-pane-drag";
import { useTabDrag, type TabDrop } from "../model/use-tab-drag";
import {
  closePane,
  closeTabAndEmptyPane,
  closeTabs as closeTabsInLayout,
  groupTitle,
  maxVisiblePanes,
  moveTab as moveTabInLayout,
  moveTabToPane,
  paneTitle,
  placePane,
  splitTab,
  visiblePaneIds,
  type PanePlacement,
  type PaneTitles,
} from "../model/workbench-layout";
import { MissionChanges } from "./MissionChanges";
import { MissionPullRequestPage } from "./MissionPullRequestPage";
import { MissionTerminal } from "./MissionTerminal";

const previewClasses: Record<PanePlacement, string> = {
  left: "inset-y-0 left-0 w-1/2",
  right: "inset-y-0 right-0 w-1/2",
  above: "inset-x-0 top-0 h-1/2",
  below: "inset-x-0 bottom-0 h-1/2",
};

const placementLabels: Record<PanePlacement, string> = {
  left: "left of",
  right: "right of",
  above: "above",
  below: "below",
};

const newPaneEdges: ReadonlyArray<PanePlacement> = ["left", "right", "above", "below"];

export type WorkbenchChat = {
  threadId: string;
  title: string;
  onlyThread: boolean;
  composerVisible: boolean;
  header: HTMLElement | null;
  showChat(targetId?: string): void;
  showPullRequests(): void;
};

export function MissionWorkbench({
  mission,
  project,
  sessions,
  children,
  costDetails,
  workspaceSummary,
  workspaceReason,
  changesRevision,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
  children: (chat: WorkbenchChat) => ReactNode;
  costDetails?: ReactNode;
  workspaceSummary?: ReactNode;
  workspaceReason?: string;
  changesRevision?: string;
}) {
  const { refresh, view } = useDesktopState();
  const [layout, setLayout] = useState(mission.layout);
  const pullRequests = usePullRequestStore((store) => store.missions[mission.id]?.pullRequests);
  const repositories = project?.repositories ?? [];
  const forge = forgeCopy(missionForge(mission, repositories, pullRequests));
  const parent =
    mission.parentMissionId === null || view.status !== "ready"
      ? undefined
      : view.snapshot.missions.find((item) => item.id === mission.parentMissionId);

  const threadNames = new Map(
    view.status === "ready"
      ? view.snapshot.threads.flatMap((thread) =>
          thread.missionId === mission.id && thread.name ? [[thread.id, thread.name] as const] : [],
        )
      : [],
  );

  const titles: PaneTitles = {
    pullRequest: forge.Request,
    thread: (pane) => threadNames.get(paneThreadId(pane, mission.id)) ?? null,
  };

  const [renaming, setRenaming] = useState<{ threadId: string; name: string } | null>(null);
  const latest = useRef(mission.layout);
  const saving = useRef(Promise.resolve());
  const pending = useRef(0);
  const savedRevision = useRef(0);
  const revision = view.status === "ready" ? view.snapshot.revision : 0;
  const [saveError, setSaveError] = useState<string>();
  const [opening, setOpening] = useState<ReadonlySet<string>>(new Set());
  const openingIds = useRef(new Set<string>());
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [creatingChat, setCreatingChat] = useState(false);
  const creatingChatRef = useRef(false);
  const mounted = useRef(true);
  const [chatError, setChatError] = useState<string>();
  const [recentChat, setRecentChat] = useState<string>();
  const [statusSlot, setStatusSlot] = useState<HTMLSpanElement | null>(null);
  const hosts = useRef(new Map<string, HTMLDivElement>());
  const parking = useRef<HTMLDivElement>(null);
  const contentHosts = useRef(new Map<string, HTMLDivElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<string | undefined>(undefined);
  const visible = visiblePaneIds(layout);
  const chats = layout.panes.filter((pane) => pane.kind === "thread");
  const chatVisible = (pane: MissionPane) =>
    layout.groups.some((group) => visible.has(group.id) && group.activeTabId === pane.id);

  const promptTarget =
    chats.find((pane) => paneThreadId(pane, mission.id) === recentChat) ??
    chats.find(chatVisible) ??
    chats[0];

  const promptThreadId = promptTarget ? paneThreadId(promptTarget, mission.id) : mission.id;

  const prompt = useMissionPrompt(mission, promptThreadId, {
    loading: false,
    error: undefined,
    status:
      (view.status === "ready"
        ? view.snapshot.activity.find((entry) => entry.threadId === promptThreadId)?.status
        : undefined) ?? "idle",
  });

  const terminals = sessions.filter(
    (session): session is TerminalSession => session.kind === "terminal",
  );

  const terminalStatuses = useRef<ReadonlyMap<string, TerminalSession["status"]> | null>(null);

  const diffs = sessions.filter((session): session is DiffSession => session.kind === "diff");
  const drag = usePaneDrag(
    mission.id,
    layout,
    (source, target, edge) => reveal(source, target, edge),
    titles,
  );

  const tabReorder = useTabReorder("application/x-chef-mission-tab", moveTab);
  const tabDrag = useTabDrag(
    mission.id,
    layout,
    (tabId, drop) => relocateTab(tabId, drop),
    () => tabReorder.announce("Tab move cancelled."),
  );

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // SAFETY: snapshots of concurrent commands can be read before the last saved layout landed and arrive after its reply; adopting one would undo that save.
    if (pending.current !== 0 || revision < savedRevision.current) return;
    latest.current = mission.layout;
    setLayout(mission.layout);
  }, [mission.layout, revision]);

  useEffect(() => {
    const current = new Map(terminals.map((session) => [session.id, session.status]));
    const previous = terminalStatuses.current ?? current;
    terminalStatuses.current = current;

    for (const session of terminals) {
      if (
        previous.get(session.id) !== "running" ||
        session.status !== "exited" ||
        session.exitCode !== 0
      )
        continue;

      const tab = latest.current.panes.find((pane) => pane.sessionId === session.id);

      if (tab) closeExitedTerminal(tab.id);
    }
  });

  function hostFor(id: string) {
    let host = hosts.current.get(id);

    if (!host) {
      host = document.createElement("div");
      host.className = "flex h-full min-h-0 min-w-0 flex-col";
      hosts.current.set(id, host);
    }

    return host;
  }

  function update(next: MissionLayout) {
    latest.current = next;
    setLayout(next);
    pending.current++;
    saving.current = saving.current.then(async () => {
      try {
        const saved = await desktop.request({
          type: "set-mission-layout",
          missionId: mission.id,
          layout: next,
        });

        savedRevision.current = saved.revision;
        setSaveError(undefined);
      } catch (cause) {
        setSaveError(`Couldn't save this mission's layout. ${userMessage(cause)}`);
      } finally {
        pending.current--;
      }
    });
  }

  function focusPane(id: string) {
    requestAnimationFrame(() => {
      if (pendingFocus.current) return;
      hosts.current
        .get(id)
        ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"], button:not(:disabled)')
        ?.focus();
    });
  }

  function reveal(
    paneId: string,
    targetId: string | null = null,
    placement: PanePlacement = "right",
  ) {
    update(placePane(latest.current, paneId, targetId, placement));
    focusPane(paneId);
  }

  function noteChat(tab: MissionPane | undefined) {
    if (tab?.kind === "thread") setRecentChat(paneThreadId(tab, mission.id));
  }

  function selectTab(groupId: string, tabId: string | null) {
    noteChat(latest.current.panes.find((tab) => tab.id === tabId));
    update({
      ...latest.current,
      groups: latest.current.groups.map((group) =>
        group.id === groupId ? { ...group, activeTabId: tabId } : group,
      ),
    });
  }

  function addPane(targetId: string | null = null, placement: PanePlacement = "right") {
    const current = latest.current;
    const visibleIds = visiblePaneIds(current);
    const groups = current.groups.filter((group) => visibleIds.has(group.id));

    if (groups.length >= 32) return;
    const id = crypto.randomUUID();
    update(
      placePane(
        {
          ...current,
          groups: [...groups, { id, tabIds: [], activeTabId: null }],
        },
        id,
        targetId,
        placement,
      ),
    );

    focusPane(id);
  }

  function showTab(groupId: string, tab: MissionPane) {
    const current = latest.current;
    const owner = current.groups.find((group) => group.tabIds.includes(tab.id));

    if (owner && visiblePaneIds(current).has(owner.id)) {
      selectTab(owner.id, tab.id);
      focusPane(owner.id);

      return;
    }

    noteChat(tab);
    update({
      ...current,
      panes: current.panes.some((item) => item.id === tab.id)
        ? current.panes
        : [...current.panes, tab],
      groups: current.groups.map((group) =>
        group.id === groupId
          ? { ...group, tabIds: [...group.tabIds, tab.id], activeTabId: tab.id }
          : {
              ...group,
              tabIds: group.tabIds.filter((id) => id !== tab.id),
              activeTabId: group.activeTabId === tab.id ? null : group.activeTabId,
            },
      ),
    });
  }

  function existingTab(kind: MissionPane["kind"]) {
    const current = latest.current;

    if (kind === "terminal")
      return current.panes.find(
        (tab) =>
          tab.kind === "terminal" &&
          tab.sessionId === null &&
          !current.groups.some((group) => group.tabIds.includes(tab.id)),
      );

    // SAFETY: agent Missions hold several chats, so adding a chat always starts a new thread.
    if (kind === "thread" && mission.harnessId) return undefined;

    return current.panes.find((tab) => tab.kind === kind);
  }

  function addTab(groupId: string, kind: MissionPane["kind"]) {
    const current = latest.current;
    const repositoryId =
      mission.workspaces.length === 1 ? mission.workspaces[0]!.repositoryId : null;

    const existing = existingTab(kind);

    if (existing) return showTab(groupId, existing);
    if (current.panes.length >= 32) return;
    if (kind === "thread") return void addChat(groupId);
    showTab(groupId, { id: crypto.randomUUID(), kind, repositoryId, sessionId: null });
  }

  async function addChat(groupId: string) {
    if (creatingChatRef.current) return;
    creatingChatRef.current = true;
    setCreatingChat(true);
    setChatError(undefined);

    try {
      const threadId = await desktop.createThread(mission.id);

      if (!mounted.current || latest.current.panes.length >= 32) return;
      showTab(groupId, {
        id: crypto.randomUUID(),
        kind: "thread",
        repositoryId: null,
        sessionId: null,
        threadId,
      });
    } catch (cause) {
      if (mounted.current) setChatError(`Couldn't start a new thread. ${userMessage(cause)}`);
    } finally {
      creatingChatRef.current = false;

      if (mounted.current) setCreatingChat(false);
    }
  }

  function releasePendingFocusNextFrame(targetId: string) {
    requestAnimationFrame(() => {
      if (pendingFocus.current === targetId) pendingFocus.current = undefined;
    });
  }

  function showPane(
    tab: MissionPane | undefined,
    add: (groupId: string) => void,
    targetId?: string,
  ) {
    if (targetId) pendingFocus.current = targetId;

    const current = latest.current;
    const currentVisible = visiblePaneIds(current);
    const owner = tab && current.groups.find((group) => group.tabIds.includes(tab.id));

    if (owner && tab) {
      if (!currentVisible.has(owner.id)) {
        update(placePane(latest.current, owner.id, null, "right"));
      }

      selectTab(owner.id, tab.id);

      if (!targetId) focusPane(owner.id);
    } else {
      let group = current.groups.find((item) => currentVisible.has(item.id));

      if (!group) {
        addPane();
        group = latest.current.groups.at(-1);
      }

      if (!group) return;
      if (tab) showTab(group.id, tab);
      else add(group.id);

      if (!targetId) focusPane(group.id);
    }
  }

  function showPullRequests() {
    showPane(
      latest.current.panes.findLast((item) => item.kind === "pull-request"),
      (groupId) => addTab(groupId, "pull-request"),
    );
  }

  function showChat(threadId: string, targetId?: string) {
    showPane(
      latest.current.panes.find(
        (item) => item.kind === "thread" && paneThreadId(item, mission.id) === threadId,
      ),
      (groupId) => {
        const tab: MissionPane = {
          id: crypto.randomUUID(),
          kind: "thread",
          repositoryId: null,
          sessionId: null,
        };

        showTab(groupId, threadId === mission.id ? tab : { ...tab, threadId });
      },
      targetId,
    );
  }

  useLayoutEffect(() => {
    const targetId = pendingFocus.current;

    if (!targetId) return;

    let attempts = 0;
    const tryFocus = () => {
      const node = document.getElementById(targetId);

      if (node && !node.closest("[hidden], [inert]")) {
        node.scrollIntoView({ block: "start", behavior: "instant" });
        node.focus({ preventScroll: true });
        releasePendingFocusNextFrame(targetId);

        return;
      }

      if (++attempts < 24) requestAnimationFrame(tryFocus);
      else if (pendingFocus.current === targetId) pendingFocus.current = undefined;
    };

    tryFocus();
  }, [layout]);

  function closeTabs(groupId: string, closing: ReadonlyArray<string>) {
    update(closeTabsInLayout(latest.current, groupId, closing));
    focusPane(groupId);
  }

  function moveTab(groupId: string, tabId: string, toIndex: number) {
    const next = moveTabInLayout(latest.current, groupId, tabId, toIndex);

    if (next !== latest.current) update(next);
  }

  function relocateTab(tabId: string, drop: TabDrop) {
    const current = latest.current;
    const tab = current.panes.find((item) => item.id === tabId);
    const source = current.groups.find((group) => group.tabIds.includes(tabId));

    if (!tab || !source) return;
    const title = paneTitle(tab, current.panes, titles);

    if (drop.kind === "strip" && drop.group === source.id) {
      const from = source.tabIds.indexOf(tabId);
      const toIndex = drop.index > from ? drop.index - 1 : drop.index;

      moveTab(source.id, tabId, toIndex);
      tabReorder.announce(`${title} moved to position ${toIndex + 1} of ${source.tabIds.length}.`);

      return;
    }

    const next =
      drop.kind === "edge"
        ? splitTab(current, tabId, drop.group, drop.placement)
        : moveTabToPane(
            current,
            tabId,
            drop.group,
            drop.kind === "strip" ? drop.index : Number.POSITIVE_INFINITY,
          );

    if (next === current) return;
    noteChat(tab);
    update(next);
    tabReorder.announce(
      drop.kind === "edge"
        ? `${title} moved to a new pane ${placementLabels[drop.placement]} ${groupTitle(next, drop.group, titles)}.`
        : `${title} moved to ${groupTitle(current, drop.group, titles)} pane.`,
    );

    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById(`tab-${tabId}`)?.focus()),
    );
  }

  function closeExitedTerminal(tabId: string) {
    const owner = latest.current.groups.find((group) => group.tabIds.includes(tabId));
    const focused = contentHosts.current.get(tabId)?.contains(document.activeElement) ?? false;
    update(closeTabAndEmptyPane(latest.current, tabId));

    if (!owner || !focused) return;
    if (latest.current.groups.some((group) => group.id === owner.id)) focusPane(owner.id);
    else addButton.current?.focus();
  }

  function changeWorkspace(paneId: string, repositoryId: string | null) {
    update({
      ...latest.current,
      panes: latest.current.panes.map((pane) =>
        pane.id === paneId ? { ...pane, repositoryId } : pane,
      ),
    });
  }

  function restoreTerminal(paneId: string, session: TerminalSession) {
    const repositoryId =
      session.repositoryId ??
      (mission.workspaces.length === 1 ? mission.workspaces[0]?.repositoryId : undefined);

    if (!repositoryId) return;
    const bound = latest.current.panes.find((pane) => pane.sessionId === session.id);

    if (bound) {
      const owner = latest.current.groups.find((group) => group.tabIds.includes(paneId));

      if (owner) showTab(owner.id, bound);

      return;
    }

    update({
      ...latest.current,
      panes: latest.current.panes.map((pane) =>
        pane.id === paneId ? { ...pane, repositoryId, sessionId: session.id } : pane,
      ),
    });

    const owner = latest.current.groups.find((group) => group.tabIds.includes(paneId));

    if (owner) focusPane(owner.id);
  }

  async function open(pane: MissionPane) {
    if (openingIds.current.has(pane.id)) return;
    const repositoryId =
      pane.repositoryId ??
      (mission.workspaces.length === 1 ? mission.workspaces[0]!.repositoryId : null);

    if (!repositoryId) return;
    const target = pane;
    openingIds.current.add(target.id);
    setOpening(new Set(openingIds.current));
    setErrors((current) => ({ ...current, [target.id]: undefined }));

    try {
      await saving.current;
      const session = await desktop.openTerminal({
        type: "open-terminal",
        missionId: mission.id,
        repositoryId,
        cols: 80,
        rows: 24,
      });

      update({
        ...latest.current,
        panes: latest.current.panes.map((item) =>
          item.id === target.id ? { ...item, repositoryId, sessionId: session.id } : item,
        ),
      });

      await saving.current;
      await refresh();
    } catch (cause) {
      setErrors((current) => ({ ...current, [target.id]: userMessage(cause) }));
    } finally {
      openingIds.current.delete(target.id);
      setOpening(new Set(openingIds.current));
    }
  }

  function resize(id: string, ratio: number) {
    const value = Math.min(90, Math.max(10, ratio));

    if (latest.current.splits.find((split) => split.id === id)?.ratio === value) return;
    update({
      ...latest.current,
      splits: latest.current.splits.map((split) =>
        split.id === id ? { ...split, ratio: value } : split,
      ),
    });
  }

  function renderNode(id: string): ReactNode {
    const split = layout.splits.find((node) => node.id === id);

    if (!split) return <PaneSlot key={id} host={hostFor(id)} parking={parking} />;
    return (
      <WorkbenchSplit
        key={split.id}
        split={split}
        first={renderNode(split.first)}
        second={renderNode(split.second)}
        onResize={(ratio) => resize(split.id, ratio)}
      />
    );
  }

  function contentHostFor(id: string) {
    let host = contentHosts.current.get(id);

    if (!host) {
      host = document.createElement("div");
      host.className = "flex h-full min-h-0 min-w-0 flex-col";
      contentHosts.current.set(id, host);
      parking.current?.append(host);
    }

    return host;
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2">
        <div className="min-w-48 flex-1">
          <div className="flex min-h-7 min-w-0 items-center gap-2">
            <h1 className="min-w-0 truncate text-sm font-semibold" title={mission.name}>
              {mission.name}
            </h1>
            <span ref={setStatusSlot} className="contents" />
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {project ? (
              <>
                <Link
                  to="/settings/projects/$projectId"
                  params={{ projectId: project.id }}
                  title={project.name}
                  className="min-w-0 max-w-1/2 shrink-0 truncate underline-offset-4 hover:text-foreground hover:underline"
                >
                  {project.name}
                </Link>
                <span aria-hidden="true">·</span>
                {mission.workspaces.length === 0 ? (
                  <span className="min-w-0 truncate">
                    {workspaceReason ?? "This Mission has no repository workspace."}
                  </span>
                ) : (
                  workspaceSummary
                )}
              </>
            ) : (
              <span className="min-w-0 truncate">No project</span>
            )}
            {parent && (
              <>
                <span aria-hidden="true">·</span>
                <span className="max-w-1/3 min-w-0 shrink-0 truncate">
                  Started by{" "}
                  <Link
                    to="/missions/$missionId"
                    params={{ missionId: parent.id }}
                    title={parent.name}
                    className="underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {parent.name}
                  </Link>
                </span>
              </>
            )}
          </div>
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-1">
          {costDetails}
          <Button
            ref={addButton}
            variant="ghost"
            size="icon-sm"
            aria-label="Add pane"
            title="Add pane"
            disabled={visible.size >= 32}
            onClick={() => addPane()}
          >
            <IconPlusMedium aria-hidden="true" />
          </Button>
        </div>
      </header>
      <div>
        {saveError && (
          <>
            <p role="alert" className="text-sm text-destructive">
              {saveError}
            </p>
            <Button variant="outline" onClick={() => update(latest.current)}>
              Retry saving layout
            </Button>
          </>
        )}
      </div>
      <p id={drag.instructionsId} className="sr-only">
        Drag pane to another pane's edge. Or press Space or Enter to pick up, Up or Down to choose a
        target pane, Left or Right to choose an edge, Enter or Space to drop, and Escape to cancel.
      </p>
      <p role="status" aria-label="Pane movement" className="sr-only">
        {drag.announcement}
      </p>
      <TabReorderStatus reorder={tabReorder} label="Pane tab movement" />
      <p id={tabDrag.instructionsId} className="sr-only">
        Drag a tab to another pane's tabs or body to move it there, or to a pane's edge to open it
        in a new pane. Or open Pane actions and choose Move.
      </p>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto">
        {layout.rootId ? (
          renderNode(layout.rootId)
        ) : (
          <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 p-6">
            <p className="text-sm text-muted-foreground">Your workspace is clear.</p>
            <Button variant="outline" onClick={() => addPane()}>
              Create a pane
            </Button>
          </div>
        )}
      </div>
      <div ref={parking} hidden inert />
      <RenameDialog
        subject="thread"
        maxLength={100}
        name={renaming?.name ?? ""}
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        onRename={async (name) => {
          if (renaming)
            await desktop.request({
              type: "rename-thread",
              missionId: mission.id,
              threadId: renaming.threadId,
              name,
            });
        }}
      />
      {layout.groups
        .filter((group) => visible.has(group.id))
        .map((group) => {
          const title = groupTitle(layout, group.id, titles);
          const selected = layout.panes.find((tab) => tab.id === group.activeTabId);
          const tabs = group.tabIds.map((id) => layout.panes.find((tab) => tab.id === id)!);
          const tabTitles = new Map(
            tabs.map((tab) => [tab.id, paneTitle(tab, layout.panes, titles)]),
          );

          const tabKeys = tabReorder.bind(
            group.id,
            group.tabIds,
            (id) => tabTitles.get(id) ?? "Tab",
          );

          const closed = layout.panes.filter(
            (tab) =>
              !layout.groups.some(
                (owner) => visible.has(owner.id) && owner.tabIds.includes(tab.id),
              ),
          );

          const paneTarget = drag.target(group.id);
          const tabTarget = tabDrag.target(group.id);
          const tabDrop = tabDrag.drop?.group === group.id ? tabDrag.drop : null;
          const stripIndex = tabDrop?.kind === "strip" ? tabDrop.index : null;
          const moveTargets = layout.groups.filter(
            (item) => item.id !== group.id && visible.has(item.id),
          );

          const canSplitTab =
            selected !== undefined && group.tabIds.length > 1 && visible.size < maxVisiblePanes;

          const preview =
            drag.dock?.target === group.id
              ? {
                  key: drag.dock.placement,
                  classes: previewClasses[drag.dock.placement],
                  label: `Drop ${drag.dock.placement}`,
                }
              : tabDrop?.kind === "edge"
                ? {
                    key: tabDrop.placement,
                    classes: previewClasses[tabDrop.placement],
                    label: `Drop ${tabDrop.placement}`,
                  }
                : tabDrop?.kind === "center"
                  ? { key: "center", classes: "inset-0", label: `Move to ${title} pane` }
                  : null;

          return createPortal(
            <section
              aria-label={`${title} pane`}
              data-pane-id={group.id}
              onDragOverCapture={(event) => {
                paneTarget.onDragOverCapture(event);
                tabTarget.onDragOverCapture(event);
              }}
              onDragLeave={(event) => {
                paneTarget.onDragLeave(event);
                tabTarget.onDragLeave(event);
              }}
              onDropCapture={(event) => {
                paneTarget.onDropCapture(event);
                tabTarget.onDropCapture(event);
              }}
              className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            >
              {preview && (
                <div
                  aria-hidden="true"
                  data-pane-drop-preview={preview.key}
                  className={`pointer-events-none absolute z-20 flex items-center justify-center border-2 border-primary bg-primary/10 ${preview.classes}`}
                >
                  <span className="rounded bg-background p-2 text-sm font-medium">
                    {preview.label}
                  </span>
                </div>
              )}
              <header
                data-pane-header
                className="flex min-w-0 shrink-0 items-center gap-1 border-b px-1 py-1"
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Drag pane: ${title}`}
                  title="Drag pane"
                  data-pane-drag
                  {...drag.handle(group.id)}
                >
                  <IconDotGrid2x3 aria-hidden="true" />
                </Button>
                <TabStrip label={`Tabs for ${title}`} drop={tabDrag.strip}>
                  {tabs.map((tab, index) => {
                    const tabTitle = tabTitles.get(tab.id)!;
                    const active = group.activeTabId === tab.id;
                    const readState =
                      tab.kind === "thread" && view.status === "ready"
                        ? view.snapshot.threads.find(
                            (thread) => thread.id === paneThreadId(tab, mission.id),
                          )
                        : undefined;

                    const unread = !active && readState !== undefined && isThreadUnread(readState);
                    const Icon =
                      tab.kind === "thread"
                        ? IconChatBubble7
                        : tab.kind === "changes"
                          ? IconDifferenceModified
                          : tab.kind === "pull-request"
                            ? IconPullRequest
                            : IconConsole;

                    const handle = tabKeys.handle(tab.id);

                    return (
                      <div
                        key={tab.id}
                        data-tab
                        data-dragging={tabDrag.dragging === tab.id ? true : undefined}
                        data-drop={
                          stripIndex === index
                            ? "before"
                            : stripIndex === tabs.length && index === tabs.length - 1
                              ? "after"
                              : undefined
                        }
                        className={`relative flex shrink-0 items-center rounded-md ${active ? "bg-muted text-foreground" : "text-muted-foreground"}`}
                      >
                        <TabContextMenu
                          tabs={tabs}
                          tab={tab}
                          onClose={(closing) =>
                            closeTabs(
                              group.id,
                              closing.map((item) => item.id),
                            )
                          }
                          onRename={
                            tab.kind === "thread"
                              ? () =>
                                  setRenaming({
                                    threadId: paneThreadId(tab, mission.id),
                                    name: tabTitle,
                                  })
                              : undefined
                          }
                        >
                          <button
                            role="tab"
                            id={`tab-${tab.id}`}
                            aria-controls={`content-${tab.id}`}
                            aria-selected={active}
                            aria-description={unread ? "Unread" : undefined}
                            tabIndex={
                              active || (group.activeTabId === null && tab.id === tabs[0]?.id)
                                ? 0
                                : -1
                            }
                            type="button"
                            className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-ring"
                            aria-describedby={`${handle["aria-describedby"]} ${tabDrag.instructionsId}`}
                            {...tabDrag.tab(tab.id, group.id)}
                            onClick={() => selectTab(group.id, tab.id)}
                            onAuxClick={(event) => {
                              if (event.button === 1) closeTabs(group.id, [tab.id]);
                            }}
                            onKeyDown={(event) => {
                              handle.onKeyDown(event);

                              if (
                                event.defaultPrevented ||
                                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
                              )
                                return;

                              event.preventDefault();
                              const index = tabs.indexOf(tab);
                              const next =
                                tabs[
                                  event.key === "Home"
                                    ? 0
                                    : event.key === "End"
                                      ? tabs.length - 1
                                      : (index +
                                          (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                                        tabs.length
                                ]!;

                              selectTab(group.id, next.id);
                              requestAnimationFrame(() =>
                                document.getElementById(`tab-${next.id}`)?.focus(),
                              );
                            }}
                          >
                            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                            <span className="max-w-48 truncate" title={tabTitle}>
                              {tabTitle}
                            </span>
                            {unread && (
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-full bg-primary"
                              />
                            )}
                          </button>
                        </TabContextMenu>
                        <div
                          data-tab-close
                          className="absolute inset-y-0 right-0 flex items-center"
                        >
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Close tab: ${tabTitle}`}
                            onClick={() => closeTabs(group.id, [tab.id])}
                          >
                            <IconCrossSmall aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                  {group.activeTabId === null && (
                    <span className="flex items-center px-3 text-xs text-muted-foreground">
                      New tab
                    </span>
                  )}
                </TabStrip>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Add tab to ${title}`}
                  title="Add tab"
                  onClick={() => selectTab(group.id, null)}
                >
                  <IconPlusMedium aria-hidden="true" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Pane actions for ${title}`}
                        className="ml-auto"
                      />
                    }
                  >
                    <IconDotGrid1x3Horizontal aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    {selected?.kind === "thread" && (
                      <>
                        <DropdownMenuItem
                          onClick={() =>
                            setRenaming({
                              threadId: paneThreadId(selected, mission.id),
                              name: tabTitles.get(selected.id)!,
                            })
                          }
                        >
                          <IconPencil aria-hidden="true" />
                          Rename thread
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                      </>
                    )}
                    <DropdownMenuItem
                      disabled={visible.size >= 32}
                      onClick={() => addPane(group.id, "right")}
                    >
                      <IconLayoutColumn aria-hidden="true" />
                      Split right
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={visible.size >= 32}
                      onClick={() => addPane(group.id, "below")}
                    >
                      <IconLayoutColumn aria-hidden="true" className="rotate-90" />
                      Split below
                    </DropdownMenuItem>
                    {selected && (moveTargets.length > 0 || canSplitTab) && (
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>
                          <IconArrowBoxRight aria-hidden="true" />
                          Move tab
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {moveTargets.map((target) => (
                            <DropdownMenuItem
                              key={target.id}
                              onClick={() =>
                                relocateTab(selected.id, { kind: "center", group: target.id })
                              }
                            >
                              To {groupTitle(layout, target.id, titles)} pane
                            </DropdownMenuItem>
                          ))}
                          {moveTargets.length > 0 && canSplitTab && <DropdownMenuSeparator />}
                          {canSplitTab &&
                            newPaneEdges.map((placement) => (
                              <DropdownMenuItem
                                key={placement}
                                onClick={() =>
                                  relocateTab(selected.id, {
                                    kind: "edge",
                                    group: group.id,
                                    placement,
                                  })
                                }
                              >
                                To new pane {placement}
                              </DropdownMenuItem>
                            ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    )}
                    {closed.length > 0 && (
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>
                          <IconArrowRotateCounterClockwise aria-hidden="true" />
                          Reopen closed tab
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {closed.map((tab) => (
                            <DropdownMenuItem key={tab.id} onClick={() => showTab(group.id, tab)}>
                              Reopen {paneTitle(tab, layout.panes, titles)}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    )}
                    {selected?.kind === "terminal" &&
                      terminals.some(
                        (session) =>
                          session.id !== selected.sessionId && session.repositoryId !== null,
                      ) && (
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>
                            <IconConsole aria-hidden="true" />
                            Saved terminals
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            {terminals
                              .filter(
                                (session) =>
                                  session.id !== selected.sessionId &&
                                  session.repositoryId !== null,
                              )
                              .map((session) => (
                                <DropdownMenuItem
                                  key={session.id}
                                  disabled={opening.has(selected.id)}
                                  onClick={() => restoreTerminal(selected.id, session)}
                                >
                                  Restore terminal {session.id.slice(0, 8)} ·{" "}
                                  {
                                    repositories.find(
                                      (repository) => repository.id === session.repositoryId,
                                    )?.name
                                  }{" "}
                                  · {session.status}
                                </DropdownMenuItem>
                              ))}
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => {
                        const next = closePane(latest.current, group.id);
                        update({
                          ...next,
                          groups: next.groups.filter((item) => item.id !== group.id),
                        });

                        addButton.current?.focus();
                      }}
                    >
                      <IconCrossSmall aria-hidden="true" />
                      Close pane
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </header>
              {selected ? (
                <div
                  role="tabpanel"
                  id={`content-${selected.id}`}
                  aria-labelledby={`tab-${selected.id}`}
                  className="flex min-h-0 min-w-0 flex-1 flex-col"
                >
                  <PaneSlot
                    key={selected.id}
                    host={contentHostFor(selected.id)}
                    parking={parking}
                  />
                </div>
              ) : (
                <ScrollArea className="min-h-0 flex-1">
                  <div className="flex flex-col items-center gap-5 p-6">
                    <div className="text-center">
                      <h2 className="text-sm font-medium">Add to your workspace</h2>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Choose a tool for this tab.
                      </p>
                    </div>
                    <div className="flex w-full max-w-xs flex-col gap-2">
                      {(
                        [
                          {
                            kind: "thread",
                            label: "Thread",
                            description: "Continue the mission",
                            Icon: IconChatBubble7,
                          },
                          {
                            kind: "changes",
                            label: "Changes",
                            description: "Review your diffs",
                            Icon: IconDifferenceModified,
                          },
                          {
                            kind: "pull-request",
                            label: forge.Request,
                            description: `Review checks and edit the ${forge.badge === "Change request" ? "change request" : forge.badge}`,
                            Icon: IconPullRequest,
                          },
                          {
                            kind: "terminal",
                            label: "Terminal",
                            description: "Run a command",
                            Icon: IconConsole,
                          },
                        ] as const
                      ).map(({ kind, label, description, Icon }) => (
                        <button
                          key={kind}
                          type="button"
                          aria-label={`Add ${label} tab`}
                          aria-busy={(kind === "thread" && creatingChat) || undefined}
                          disabled={
                            (layout.panes.length >= 32 && !existingTab(kind)) ||
                            (kind === "thread" && creatingChat)
                          }
                          onClick={() => addTab(group.id, kind)}
                          className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left hover:bg-accent active:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                        >
                          <Icon
                            aria-hidden="true"
                            className="size-5 shrink-0 text-muted-foreground"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">{label}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {description}
                            </span>
                          </span>
                          <IconChevronRight
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground"
                          />
                        </button>
                      ))}
                    </div>
                    {chatError && (
                      <p role="alert" className="text-sm text-destructive">
                        {chatError}
                      </p>
                    )}
                    {closed.length > 0 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
                          Reopen closed tab
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                          {closed.map((tab) => (
                            <DropdownMenuItem key={tab.id} onClick={() => showTab(group.id, tab)}>
                              Reopen {paneTitle(tab, layout.panes, titles)}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    {layout.panes.length >= 32 && (
                      <p role="status" className="text-xs text-muted-foreground">
                        32 tabs saved. Reopen a saved tab to continue.
                      </p>
                    )}
                  </div>
                </ScrollArea>
              )}
            </section>,
            hostFor(group.id),
            group.id,
          );
        })}
      {layout.panes.map((pane) => {
        const title = paneTitle(pane, layout.panes, titles);
        const session = terminals.find((item) => item.id === pane.sessionId);
        const repositoryId =
          pane.repositoryId ??
          (mission.workspaces.length === 1 ? mission.workspaces[0]!.repositoryId : undefined);

        const owner = layout.groups.find((group) => group.tabIds.includes(pane.id));

        if (
          (!owner || !visible.has(owner.id) || owner.activeTabId !== pane.id) &&
          pane.kind !== "thread"
        )
          return null;

        return createPortal(
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${pane.kind === "thread" && !mission.harnessId ? "overflow-y-auto" : "overflow-hidden"}`}
          >
            {pane.kind === "terminal" && mission.workspaces.length > 1 && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 border-b p-3">
                <label htmlFor={`workspace-${pane.id}`} className="text-xs text-muted-foreground">
                  Workspace for {title}
                </label>
                <Select
                  value={repositoryId ?? null}
                  disabled={pane.sessionId !== null || opening.has(pane.id)}
                  onValueChange={(value: string | null) => changeWorkspace(pane.id, value)}
                  items={mission.workspaces.map((workspace) => ({
                    value: workspace.repositoryId,
                    label:
                      repositories.find((repository) => repository.id === workspace.repositoryId)
                        ?.name ?? workspace.repositoryId,
                  }))}
                >
                  <SelectTrigger id={`workspace-${pane.id}`}>
                    <SelectValue placeholder="Choose a workspace" />
                  </SelectTrigger>
                  <SelectContent>
                    {mission.workspaces.map((workspace) => (
                      <SelectItem key={workspace.repositoryId} value={workspace.repositoryId}>
                        {repositories.find((repository) => repository.id === workspace.repositoryId)
                          ?.name ?? workspace.repositoryId}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {pane.kind === "thread" ? (
              children({
                threadId: paneThreadId(pane, mission.id),
                title,
                onlyThread: chats.length === 1,
                composerVisible: chatVisible(pane),
                header: statusSlot,
                showChat: (targetId) => showChat(paneThreadId(pane, mission.id), targetId),
                showPullRequests,
              })
            ) : pane.kind === "pull-request" ? (
              <MissionPullRequestPage
                mission={mission}
                project={project}
                prompt={mission.harnessId ? prompt : undefined}
                onPromptSent={() => showChat(promptThreadId)}
              />
            ) : (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {pane.kind === "changes" ? (
                  <MissionChanges
                    mission={mission}
                    project={project}
                    sessions={diffs}
                    selected={pane.repositoryId}
                    revision={changesRevision}
                    onSelect={(repositoryId) => changeWorkspace(pane.id, repositoryId)}
                    onShowPullRequest={showPullRequests}
                  />
                ) : repositoryId ? (
                  pane.sessionId && !session ? (
                    <p role="status" className="p-3">
                      <ThinkingShimmer>Restoring terminal Session…</ThinkingShimmer>
                    </p>
                  ) : (
                    <MissionTerminal
                      session={session}
                      opening={opening.has(pane.id)}
                      error={errors[pane.id]}
                      onOpen={() => void open(pane)}
                    />
                  )
                ) : (
                  <p className="p-3 text-sm text-muted-foreground">
                    {mission.workspaces.length === 0
                      ? "This mission has no prepared workspace. A terminal needs a Repository workspace."
                      : "Choose an available workspace before opening a terminal."}
                  </p>
                )}
              </div>
            )}
          </div>,
          contentHostFor(pane.id),
          `content-${pane.id}`,
        );
      })}
    </div>
  );
}

function WorkbenchSplit({
  split,
  first,
  second,
  onResize,
}: {
  split: MissionSplit;
  first: ReactNode;
  second: ReactNode;
  onResize(ratio: number): void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const orientation =
    split.orientation === "horizontal" && width >= 641 ? "horizontal" : "vertical";

  useLayoutEffect(() => {
    const element = container.current;

    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={container}
      className={
        orientation === "horizontal" ? "h-full min-h-64 min-w-0" : "h-full min-h-132 min-w-0"
      }
    >
      <ResizablePanelGroup
        key={orientation}
        orientation={orientation}
        defaultLayout={{ [split.first]: split.ratio, [split.second]: 100 - split.ratio }}
        onLayoutChanged={(next, { isUserInteraction, requestedLayout }) => {
          const ratio = (requestedLayout ?? next)[split.first];

          if (isUserInteraction && ratio !== undefined) onResize(ratio);
        }}
        className="min-h-0 min-w-0"
      >
        <ResizablePanel
          id={split.first}
          minSize={orientation === "horizontal" ? "320px" : "256px"}
          className="min-h-0 min-w-0"
        >
          {first}
        </ResizablePanel>
        <ResizableHandle withHandle aria-label="Resize panes" />
        <ResizablePanel
          id={split.second}
          minSize={orientation === "horizontal" ? "320px" : "256px"}
          className="min-h-0 min-w-0"
        >
          {second}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

function PaneSlot({
  host,
  parking,
}: {
  host: HTMLDivElement;
  parking: RefObject<HTMLDivElement | null>;
}) {
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slot.current?.append(host);

    return () => {
      parking.current?.append(host);
    };
  }, [host, parking]);

  return <div ref={slot} className="h-full min-h-0 min-w-0" />;
}
