import { IconChatBubble7 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChatBubble7";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconCrossSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossSmall";
import { IconDifferenceModified } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDifferenceModified";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconDotGrid2x3 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid2x3";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import type {
  DiffSession,
  Project,
  Session,
  TerminalSession,
  Thread,
  ThreadLayout,
  ThreadPane,
  ThreadSplit,
} from "@chef/domain";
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
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@chef/ui/components/empty";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@chef/ui/components/resizable";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Spinner } from "@chef/ui/components/spinner";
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
import { usePaneDrag } from "../model/use-pane-drag";
import {
  closePane,
  groupTitle,
  paneTitle,
  placePane,
  visiblePaneIds,
  type PanePlacement,
} from "../model/workbench-layout";
import { TerminalCloseDialog } from "./TerminalCloseDialog";
import { ThreadChanges } from "./ThreadChanges";
import { ThreadTerminal } from "./ThreadTerminal";

import "./workbench-tabs.css";

const previewClasses: Record<PanePlacement, string> = {
  left: "inset-y-0 left-0 w-1/2",
  right: "inset-y-0 right-0 w-1/2",
  above: "inset-x-0 top-0 h-1/2",
  below: "inset-x-0 bottom-0 h-1/2",
};

export function ThreadWorkbench({
  thread,
  project,
  sessions,
  children,
  accountDetails,
  costDetails,
  runStatus,
  runControl,
  runDetails,
  workspaceSummary,
  workspaceReason,
}: {
  thread: Thread;
  project: Project;
  sessions: ReadonlyArray<Session>;
  children: ReactNode;
  accountDetails?: ReactNode;
  costDetails?: ReactNode;
  runStatus?: (showChat: (targetId: string) => void) => ReactNode;
  runControl?: ReactNode;
  runDetails?: ReactNode;
  workspaceSummary?: ReactNode;
  workspaceReason?: string;
}) {
  const { refresh } = useDesktopState();
  const [layout, setLayout] = useState(thread.layout);
  const latest = useRef(thread.layout);
  const saving = useRef(Promise.resolve());
  const pending = useRef(0);
  const [saveError, setSaveError] = useState<string>();
  const [opening, setOpening] = useState<ReadonlySet<string>>(new Set());
  const openingIds = useRef(new Set<string>());
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [closeRequest, setCloseRequest] = useState<{
    threadId: string;
    groupId: string;
    tabId: string;
    sessionId: string;
    stopping: boolean;
  }>();

  const closing = closeRequest?.threadId === thread.id ? closeRequest : undefined;
  const currentThreadId = useRef(thread.id);
  currentThreadId.current = thread.id;
  const hosts = useRef(new Map<string, HTMLDivElement>());
  const parking = useRef<HTMLDivElement>(null);
  const contentHosts = useRef(new Map<string, HTMLDivElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const visible = visiblePaneIds(layout);
  const terminals = sessions.filter(
    (session): session is TerminalSession => session.kind === "terminal",
  );

  const diffs = sessions.filter((session): session is DiffSession => session.kind === "diff");
  const drag = usePaneDrag(thread.id, layout, (source, target, edge) =>
    reveal(source, target, edge),
  );

  useEffect(() => {
    if (pending.current !== 0) return;
    latest.current = thread.layout;
    setLayout(thread.layout);
  }, [thread.layout]);

  function hostFor(id: string) {
    let host = hosts.current.get(id);

    if (!host) {
      host = document.createElement("div");
      host.className = "flex h-full min-h-0 min-w-0 flex-col";
      hosts.current.set(id, host);
    }

    return host;
  }

  function update(next: ThreadLayout) {
    latest.current = next;
    setLayout(next);
    pending.current++;
    saving.current = saving.current.then(async () => {
      try {
        await desktop.request({ type: "set-thread-layout", threadId: thread.id, layout: next });
        setSaveError(undefined);
      } catch (cause) {
        setSaveError(`Couldn't save this thread's layout. ${userMessage(cause)}`);
      } finally {
        pending.current--;
      }
    });
  }

  function focusPane(id: string) {
    requestAnimationFrame(() =>
      hosts.current
        .get(id)
        ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"], button:not(:disabled)')
        ?.focus(),
    );
  }

  function reveal(
    paneId: string,
    targetId: string | null = null,
    placement: PanePlacement = "right",
  ) {
    update(placePane(latest.current, paneId, targetId, placement));
    focusPane(paneId);
  }

  function selectTab(groupId: string, tabId: string | null) {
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

  function showTab(groupId: string, tab: ThreadPane) {
    const current = latest.current;
    const owner = current.groups.find((group) => group.tabIds.includes(tab.id));

    if (owner && visiblePaneIds(current).has(owner.id)) {
      selectTab(owner.id, tab.id);
      focusPane(owner.id);

      return;
    }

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

  function existingTab(kind: ThreadPane["kind"]) {
    const current = latest.current;
    const repositoryId = thread.workspaces.length === 1 ? thread.workspaces[0]!.repositoryId : null;

    if (kind === "chat") return current.panes.find((tab) => tab.kind === "chat");
    if (kind === "terminal")
      return current.panes.find(
        (tab) =>
          tab.kind === "terminal" &&
          tab.sessionId === null &&
          !current.groups.some((group) => group.tabIds.includes(tab.id)),
      );

    const changes = current.panes.filter((tab) => tab.kind === "changes");

    return (
      changes.find((tab) => tab.repositoryId === repositoryId) ??
      (thread.workspaces.every((workspace) =>
        changes.some((tab) => tab.repositoryId === workspace.repositoryId),
      )
        ? changes[0]
        : undefined)
    );
  }

  function addTab(groupId: string, kind: ThreadPane["kind"]) {
    const current = latest.current;
    const repositoryId = thread.workspaces.length === 1 ? thread.workspaces[0]!.repositoryId : null;
    const existing = existingTab(kind);

    if (existing) return showTab(groupId, existing);
    if (current.panes.length >= 32) return;
    showTab(groupId, { id: crypto.randomUUID(), kind, repositoryId, sessionId: null });
  }

  function showChat(targetId: string) {
    const current = latest.current;
    const currentVisible = visiblePaneIds(current);
    const tab = current.panes.findLast((item) => item.kind === "chat");
    const owner = tab && current.groups.find((group) => group.tabIds.includes(tab.id));

    if (owner && tab) {
      if (!currentVisible.has(owner.id)) reveal(owner.id);
      selectTab(owner.id, tab.id);
    } else {
      let group = current.groups.find((item) => currentVisible.has(item.id));

      if (!group) {
        addPane();
        group = latest.current.groups.at(-1);
      }

      if (!group) return;
      if (tab) showTab(group.id, tab);
      else addTab(group.id, "chat");
    }

    requestAnimationFrame(() => {
      const node = document.getElementById(targetId);

      if (!node || node.closest("[hidden], [inert]")) return;
      node.scrollIntoView({ block: "start", behavior: "instant" });
      node.focus({ preventScroll: true });
    });
  }

  function closeTab(groupId: string, tabId: string) {
    const current = latest.current;
    update({
      ...current,
      groups: current.groups.map((group) => {
        if (group.id !== groupId) return group;
        const tabIds = group.tabIds.filter((id) => id !== tabId);

        return {
          ...group,
          tabIds,
          activeTabId:
            group.activeTabId === tabId
              ? (tabIds[Math.max(0, group.tabIds.indexOf(tabId) - 1)] ?? null)
              : group.activeTabId,
        };
      }),
    });

    focusPane(groupId);
  }

  function requestCloseTab(groupId: string, tabId: string) {
    const pane = latest.current.panes.find((item) => item.id === tabId);
    const session = pane?.sessionId
      ? terminals.find((item) => item.id === pane.sessionId)
      : undefined;

    if (pane?.kind === "terminal" && session?.status === "running") {
      setCloseRequest({
        threadId: thread.id,
        groupId,
        tabId,
        sessionId: session.id,
        stopping: false,
      });

      return;
    }

    closeTab(groupId, tabId);
  }

  async function stopAndCloseTab() {
    if (!closing) return;
    const target = { ...closing, stopping: true };
    setCloseRequest(target);

    try {
      await desktop.terminalCommand({ type: "terminate-terminal", sessionId: target.sessionId });
    } catch (cause) {
      setCloseRequest((current) => (current === target ? { ...target, stopping: false } : current));

      throw cause;
    }

    setCloseRequest((current) => (current === target ? undefined : current));

    if (currentThreadId.current === target.threadId) closeTab(target.groupId, target.tabId);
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
      (thread.workspaces.length === 1 ? thread.workspaces[0]?.repositoryId : undefined);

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

  async function open(pane: ThreadPane) {
    if (openingIds.current.has(pane.id)) return;
    const repositoryId =
      pane.repositoryId ??
      (thread.workspaces.length === 1 ? thread.workspaces[0]!.repositoryId : null);

    if (!repositoryId) return;
    const target = pane;
    openingIds.current.add(target.id);
    setOpening(new Set(openingIds.current));
    setErrors((current) => ({ ...current, [target.id]: undefined }));

    try {
      await saving.current;
      const session = await desktop.openTerminal({
        type: "open-terminal",
        threadId: thread.id,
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
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="min-w-0 truncate text-sm font-semibold" title={thread.name}>
              {thread.name}
            </h1>
            {runStatus?.(showChat)}
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Link
              to="/settings/projects/$projectId"
              params={{ projectId: project.id }}
              title={project.name}
              className="min-w-0 max-w-1/2 shrink-0 truncate underline-offset-4 hover:text-foreground hover:underline"
            >
              {project.name}
            </Link>
            <span aria-hidden="true">·</span>
            {thread.workspaces.length === 0 ? (
              <span className="min-w-0 truncate">
                {workspaceReason ?? "This Thread has no repository workspace."}
              </span>
            ) : (
              workspaceSummary
            )}
          </div>
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-1">
          {accountDetails}
          {costDetails}
          {runControl}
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
      {runDetails && <div className="shrink-0 border-b px-4 py-2">{runDetails}</div>}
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
      {layout.groups
        .filter((group) => visible.has(group.id))
        .map((group) => {
          const title = groupTitle(layout, group.id);
          const selected = layout.panes.find((tab) => tab.id === group.activeTabId);
          const tabs = group.tabIds.map((id) => layout.panes.find((tab) => tab.id === id)!);
          const closed = layout.panes.filter(
            (tab) =>
              !layout.groups.some(
                (owner) => visible.has(owner.id) && owner.tabIds.includes(tab.id),
              ),
          );

          return createPortal(
            <section
              aria-label={`${title} pane`}
              data-pane-id={group.id}
              {...drag.target(group.id)}
              className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            >
              {drag.dock?.target === group.id && (
                <div
                  aria-hidden="true"
                  data-pane-drop-preview={drag.dock.placement}
                  className={`pointer-events-none absolute z-20 flex items-center justify-center border-2 border-primary bg-primary/10 ${previewClasses[drag.dock.placement]}`}
                >
                  <span className="rounded bg-background p-2 text-sm font-medium">
                    Drop {drag.dock.placement}
                  </span>
                </div>
              )}
              <header className="flex min-w-0 shrink-0 items-center gap-1 border-b px-1 py-1">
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
                <PaneTabStrip title={title}>
                  {tabs.map((tab) => {
                    const tabTitle = paneTitle(tab, layout.panes);
                    const active = group.activeTabId === tab.id;
                    const Icon =
                      tab.kind === "chat"
                        ? IconChatBubble7
                        : tab.kind === "changes"
                          ? IconDifferenceModified
                          : IconConsole;

                    return (
                      <div
                        key={tab.id}
                        data-workbench-tab
                        className={`relative flex shrink-0 items-center rounded-md ${active ? "bg-muted text-foreground" : "text-muted-foreground"}`}
                      >
                        <button
                          role="tab"
                          id={`tab-${tab.id}`}
                          aria-controls={`content-${tab.id}`}
                          aria-selected={active}
                          tabIndex={
                            active || (group.activeTabId === null && tab.id === tabs[0]?.id)
                              ? 0
                              : -1
                          }
                          type="button"
                          className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-ring"
                          onClick={() => selectTab(group.id, tab.id)}
                          onKeyDown={(event) => {
                            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
                              return;

                            event.preventDefault();
                            const index = tabs.indexOf(tab);
                            const next =
                              tabs[
                                event.key === "Home"
                                  ? 0
                                  : event.key === "End"
                                    ? tabs.length - 1
                                    : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                                      tabs.length
                              ]!;

                            selectTab(group.id, next.id);
                            requestAnimationFrame(() =>
                              document.getElementById(`tab-${next.id}`)?.focus(),
                            );
                          }}
                        >
                          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                          <span>{tabTitle}</span>
                        </button>
                        <div
                          data-tab-close
                          className="absolute inset-y-0 right-0 flex items-center"
                        >
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Close tab: ${tabTitle}`}
                            onClick={() => requestCloseTab(group.id, tab.id)}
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
                </PaneTabStrip>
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
                    <DropdownMenuItem
                      disabled={visible.size >= 32}
                      onClick={() => addPane(group.id, "right")}
                    >
                      Split right
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={visible.size >= 32}
                      onClick={() => addPane(group.id, "below")}
                    >
                      Split below
                    </DropdownMenuItem>
                    {closed.length > 0 && (
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>Reopen closed tab</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {closed.map((tab) => (
                            <DropdownMenuItem key={tab.id} onClick={() => showTab(group.id, tab)}>
                              Reopen {paneTitle(tab, layout.panes)}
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
                          <DropdownMenuSubTrigger>Saved terminals</DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            {terminals
                              .filter(
                                (session) =>
                                  session.id !== selected.sessionId &&
                                  session.repositoryId !== null,
                              )
                              .map((session, _index, saved) => (
                                <DropdownMenuItem
                                  key={session.id}
                                  disabled={opening.has(selected.id)}
                                  onClick={() => restoreTerminal(selected.id, session)}
                                >
                                  <IconConsole aria-hidden="true" />
                                  <span className="min-w-0 truncate">
                                    {project.repositories.find(
                                      (repository) => repository.id === session.repositoryId,
                                    )?.name ?? "Terminal"}
                                  </span>
                                  {saved.some(
                                    (other) =>
                                      other.id !== session.id &&
                                      other.repositoryId === session.repositoryId,
                                  ) && (
                                    <span className="text-xs text-muted-foreground">
                                      {session.id.slice(0, 6)}
                                    </span>
                                  )}
                                  <span className="ml-auto pl-4 text-xs text-muted-foreground">
                                    {session.status === "running"
                                      ? "Running"
                                      : session.status === "interrupted"
                                        ? "Interrupted"
                                        : session.exitCode === null
                                          ? "Exited"
                                          : `Exited (code ${session.exitCode})`}
                                  </span>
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
                <div className="flex min-h-0 flex-1 flex-col items-center gap-5 overflow-y-auto p-6">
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
                          kind: "chat",
                          label: "Chat",
                          description: "Continue the thread",
                          Icon: IconChatBubble7,
                        },
                        {
                          kind: "changes",
                          label: "Changes",
                          description: "Review your diffs",
                          Icon: IconDifferenceModified,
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
                        disabled={layout.panes.length >= 32 && !existingTab(kind)}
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
                  {closed.length > 0 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
                        Reopen closed tab
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        {closed.map((tab) => (
                          <DropdownMenuItem key={tab.id} onClick={() => showTab(group.id, tab)}>
                            Reopen {paneTitle(tab, layout.panes)}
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
              )}
            </section>,
            hostFor(group.id),
            group.id,
          );
        })}
      {layout.panes.map((pane) => {
        const title = paneTitle(pane, layout.panes);
        const session = terminals.find((item) => item.id === pane.sessionId);
        const repositoryId =
          pane.repositoryId ??
          (thread.workspaces.length === 1 ? thread.workspaces[0]!.repositoryId : undefined);

        const workspaces = thread.workspaces.filter(
          (workspace) =>
            pane.kind !== "changes" ||
            !layout.panes.some(
              (other) =>
                other.id !== pane.id &&
                other.kind === "changes" &&
                other.repositoryId === workspace.repositoryId,
            ),
        );

        const owner = layout.groups.find((group) => group.tabIds.includes(pane.id));

        if (
          (!owner || !visible.has(owner.id) || owner.activeTabId !== pane.id) &&
          pane.kind !== "chat"
        )
          return null;

        return createPortal(
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${pane.kind === "chat" && !thread.harnessId ? "overflow-y-auto" : "overflow-hidden"}`}
          >
            {pane.kind !== "chat" && thread.workspaces.length > 1 && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 border-b px-2 py-1">
                <label htmlFor={`workspace-${pane.id}`} className="text-xs text-muted-foreground">
                  Workspace<span className="sr-only"> for {title}</span>
                </label>
                <Select
                  value={repositoryId ?? null}
                  disabled={pane.sessionId !== null || opening.has(pane.id)}
                  onValueChange={(value: string | null) => changeWorkspace(pane.id, value)}
                  items={workspaces.map((workspace) => ({
                    value: workspace.repositoryId,
                    label:
                      project.repositories.find(
                        (repository) => repository.id === workspace.repositoryId,
                      )?.name ?? workspace.repositoryId,
                  }))}
                >
                  <SelectTrigger id={`workspace-${pane.id}`} size="sm">
                    <SelectValue placeholder="Choose a workspace" />
                  </SelectTrigger>
                  <SelectContent>
                    {workspaces.map((workspace) => (
                      <SelectItem key={workspace.repositoryId} value={workspace.repositoryId}>
                        {project.repositories.find(
                          (repository) => repository.id === workspace.repositoryId,
                        )?.name ?? workspace.repositoryId}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {pane.kind === "changes" && workspaces.length < thread.workspaces.length && (
                  <p className="text-xs text-muted-foreground">
                    Other workspaces already have a Changes pane.
                  </p>
                )}
              </div>
            )}
            {pane.kind === "chat" ? (
              children
            ) : (
              <div
                className={`flex min-h-0 min-w-0 flex-1 flex-col ${pane.kind === "changes" ? "gap-3 p-3" : ""}`}
              >
                {errors[pane.id] && (
                  <p
                    role="alert"
                    className={`text-sm text-destructive ${pane.kind === "changes" ? "" : "border-b px-3 py-2"}`}
                  >
                    {errors[pane.id]}
                  </p>
                )}
                {pane.kind === "changes" ? (
                  <ThreadChanges thread={thread} repositoryId={repositoryId} sessions={diffs} />
                ) : repositoryId ? (
                  pane.sessionId && !session ? (
                    <div
                      role="status"
                      className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
                    >
                      <span className="motion-reduce:hidden">
                        <Spinner aria-hidden="true" />
                      </span>
                      Restoring terminal…
                    </div>
                  ) : (
                    <ThreadTerminal
                      session={session}
                      opening={opening.has(pane.id)}
                      onOpen={() => void open(pane)}
                    />
                  )
                ) : (
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <IconConsole aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyDescription>
                        {thread.workspaces.length === 0
                          ? "No workspace prepared for this thread."
                          : "Choose a workspace to open a terminal."}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </div>
            )}
          </div>,
          contentHostFor(pane.id),
          `content-${pane.id}`,
        );
      })}
      <TerminalCloseDialog
        open={closing !== undefined}
        onOpenChange={(open) => {
          if (!open) setCloseRequest(undefined);
        }}
        onKeepRunning={() => {
          if (!closing) return;
          setCloseRequest(undefined);
          closeTab(closing.groupId, closing.tabId);
        }}
        onStop={stopAndCloseTab}
        stopping={closing?.stopping ?? false}
      />
    </div>
  );
}

function WorkbenchSplit({
  split,
  first,
  second,
  onResize,
}: {
  split: ThreadSplit;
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

function PaneTabStrip({ title, children }: { title: string; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = viewport.current!;
    const content = contents.current!;
    const update = () => {
      element.dataset.scrollLeft = String(element.scrollLeft > 1);
      element.dataset.scrollRight = String(
        element.scrollWidth - element.clientWidth - element.scrollLeft > 1,
      );
    };

    const observer = new ResizeObserver(update);

    observer.observe(element);
    observer.observe(content);
    element.addEventListener("scroll", update, { passive: true });
    update();

    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, []);

  return (
    <div data-tab-strip className="relative min-w-0">
      <div
        ref={viewport}
        role="tablist"
        aria-label={`Tabs for ${title}`}
        className="overflow-x-auto"
      >
        <div ref={contents} className="flex w-max items-center gap-0.5">
          {children}
        </div>
      </div>
    </div>
  );
}
