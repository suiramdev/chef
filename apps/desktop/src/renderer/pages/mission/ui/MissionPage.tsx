import {
  isMissionUnread,
  isThreadUnread,
  type Mission,
  type Project,
  type Session,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { LoadingText } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { Effect } from "effect";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useUnsent } from "../../../shared/model";
import { ActivityLinkContext, useThread, type ThreadState } from "../../../widgets/chat-transcript";
import { useFileExplorer } from "../model/file-explorer";
import { useMissionThreadUsage, type MissionThreadUsage } from "../model/mission-thread-usage";
import { refreshMissionWorkspaces } from "../model/workspace-refresh";
import { FileViewer } from "./FileViewer";
import { MissionHeader } from "./MissionHeader";
import { missionActivity, MissionSidebar } from "./MissionSidebar";
import { MissionThread } from "./MissionThread";

const noEntries: ThreadState["entries"] = [];

const statusLabels = {
  idle: "No active agent Run",
  preparing: "Preparing project context…",
  running: "Agent responding…",
  "awaiting-approval": "Waiting for your approval",
  completed: "Response complete",
  failed: "Agent failed",
  cancelled: "Agent stopped",
  interrupted: "Agent interrupted",
};

export function MissionPage({ missionId }: { missionId: string }) {
  const { view } = useDesktopState();
  const opened =
    view.status === "ready"
      ? view.snapshot.missions.find((item) => item.id === missionId)
      : undefined;

  const exists = opened !== undefined;
  const lastActivityAt = opened?.lastActivityAt;
  // SAFETY: an agent Mission is read conversation by conversation, when each is shown.
  const unread = opened !== undefined && !opened.harnessId && isMissionUnread(opened, []);
  const readActivity = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!exists) return;
    void desktop
      .navigate({ type: "select-mission", missionId })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [missionId, exists]);

  useEffect(() => {
    if (lastActivityAt === undefined) return;
    const activityKey = `${missionId}@${lastActivityAt}`;

    if (readActivity.current === activityKey) return;
    readActivity.current = activityKey;

    if (!unread) return;
    void desktop
      .navigate({ type: "set-mission-read", missionId, read: true })
      .catch(() => toast.error("Couldn't mark this mission as read."));
  }, [missionId, lastActivityAt, unread]);

  if (view.status !== "ready")
    return (
      <div role="status" className="flex items-center justify-center p-6">
        <LoadingText>Loading mission…</LoadingText>
      </div>
    );

  const mission = view.snapshot.missions.find((item) => item.id === missionId);
  const project =
    mission?.projectId === null
      ? null
      : view.snapshot.projects.find((item) => item.id === mission?.projectId);

  if (!mission || project === undefined)
    return (
      <Empty role="region" aria-labelledby="mission-not-found-title">
        <EmptyHeader>
          <EmptyTitle>
            <h1 id="mission-not-found-title">Mission not found</h1>
          </EmptyTitle>
          <EmptyDescription>
            This Mission is no longer available. Start another Mission or choose a Project.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<Link to="/" />}>New mission</Button>
          <Button variant="outline" render={<Link to="/settings/projects" />}>
            View Projects
          </Button>
        </EmptyContent>
      </Empty>
    );

  return (
    <MissionScreen
      key={mission.id}
      mission={mission}
      project={project}
      sessions={view.snapshot.sessions.filter((session) => session.missionId === mission.id)}
    />
  );
}

// SAFETY: a Mission shows one conversation at a time; its activity, changes and terminal share one sidebar on the right, closed until asked for.
function MissionScreen({
  mission,
  project,
  sessions,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
}) {
  const { view } = useDesktopState();
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const activity = useMemo(
    () => snapshot?.activity.filter((entry) => entry.missionId === mission.id) ?? [],
    [snapshot, mission.id],
  );

  const threadId = mission.harnessId ? mission.id : undefined;

  const archived = mission.archivedAt !== null;
  const sidebarId = useId();
  const [sidebar, setSidebar] = useUnsent(`mission-sidebar:${mission.id}`, false);
  const [tab, setTab] = useUnsent(`mission-sidebar-tab:${mission.id}`, "activity");
  const [terminal, setTerminal] = useState(false);
  const [handOff, setHandOff] = useState<string | null>(null);
  const usage = useMissionThreadUsage();
  const revision = activity.map((entry) => `${entry.threadId}:${entry.status}`).join();
  const explorer = useFileExplorer(mission, revision);
  const changed = useChangedFileCount(mission, `${revision}#${explorer.saves}`);
  const [entries, setEntries] = useState<ThreadState["entries"]>(noEntries);
  const handOffs = missionActivity(entries, mission, snapshot?.missions ?? []);

  useEffect(() => {
    void refreshMissionWorkspaces(mission.id, false)?.catch(() => undefined);
  }, [mission.id]);

  const openActivity = useMemo(
    () => (itemId?: string) => {
      setSidebar(true);
      setTab("activity");
      setHandOff(itemId ?? null);
    },
    [setSidebar, setTab],
  );

  function closeFile() {
    explorer.close();
    document
      .getElementById(sidebarId)
      ?.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]')
      ?.focus();
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <MissionHeader
        mission={mission}
        project={project}
        usage={usage}
        sidebarId={sidebarId}
        sidebarOpen={sidebar}
        onSidebarOpenChange={setSidebar}
      />
      <div className="@container relative flex min-h-0 min-w-0 flex-1">
        <ActivityLinkContext value={openActivity}>
          <div className="relative flex min-w-0 flex-1">
            <div className="flex min-w-0 flex-1" inert={explorer.opened !== null}>
              {threadId ? (
                <ConversationPane
                  key={threadId}
                  mission={mission}
                  project={project}
                  threadId={threadId}
                  usage={usage}
                  onEntries={setEntries}
                />
              ) : (
                <Empty className="min-w-0 flex-1">
                  <EmptyHeader>
                    <EmptyTitle>No conversation</EmptyTitle>
                    <EmptyDescription>
                      {archived
                        ? "This mission only holds terminal Sessions. Unarchive it from the sidebar to open its Terminal."
                        : "This mission only holds terminal Sessions. Open its Terminal or Changes in the sidebar on the right."}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
            {explorer.opened && (
              <FileViewer
                key={`${explorer.opened.repositoryId}:${explorer.opened.path}`}
                mission={mission}
                opened={explorer.opened}
                version={explorer.version}
                onSaved={explorer.saved}
                onClose={closeFile}
              />
            )}
          </div>
        </ActivityLinkContext>
        {sidebar && (
          <MissionSidebar
            id={sidebarId}
            mission={mission}
            project={project}
            sessions={sessions}
            tab={tab}
            onTabChange={setTab}
            terminal={terminal}
            onTerminalChange={setTerminal}
            activity={handOffs}
            selected={handOff}
            onSelect={setHandOff}
            changed={changed}
            explorer={explorer}
            revision={revision}
            threadId={threadId}
            onPromptSent={() => setSidebar(false)}
          />
        )}
      </div>
    </div>
  );
}

// SAFETY: the badge on Changes counts the files changed across the Mission's workspaces; it re-reads them when a run starts or ends and when the window regains focus.
function useChangedFileCount(mission: Mission, revision: string): number | undefined {
  const [count, setCount] = useState<number>();
  const [focus, setFocus] = useState(0);
  const workspaces = mission.workspaces.map((workspace) => workspace.repositoryId).join();

  useEffect(() => {
    const onFocus = () => setFocus((value) => value + 1);

    window.addEventListener("focus", onFocus);

    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    let current = true;
    const repositories = workspaces ? workspaces.split(",") : [];

    void Promise.all(
      repositories.map((repositoryId) => desktop.workspaceChanges(mission.id, repositoryId)),
    ).then(
      (changes) => {
        if (current)
          setCount(
            changes.reduce(
              (total, change) => total + new Set(change.files.map((file) => file.path)).size,
              0,
            ),
          );
      },
      () => {
        if (current) setCount(undefined);
      },
    );

    return () => {
      current = false;
    };
  }, [mission.id, workspaces, revision, focus]);

  return count;
}

function ConversationPane({
  mission,
  project,
  threadId,
  usage,
  onEntries,
}: {
  mission: Mission;
  project: Project | null;
  threadId: string;
  usage: MissionThreadUsage;
  onEntries(entries: ThreadState["entries"]): void;
}) {
  const thread = useThread(mission.id, threadId);
  const { connectionLost, view } = useDesktopState();
  const record =
    view.status === "ready"
      ? view.snapshot.threads.find((item) => item.id === threadId)
      : undefined;

  const readKey =
    record && isThreadUnread(record) ? `${threadId}@${record.lastActivityAt}` : undefined;

  const marked = useRef<string | undefined>(undefined);
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const cancelling = useRef(false);
  const mounted = useRef(true);
  const active = ["preparing", "running", "awaiting-approval"].includes(thread.status);
  const { events, loading, error, entries } = thread;
  const stopReason = connectionLost
    ? "Reconnect before stopping the agent."
    : thread.loading
      ? "Restore the conversation before stopping the agent."
      : thread.error
        ? "Restore the connection and the conversation before stopping the agent."
        : stopping
          ? "Waiting for the agent to stop."
          : undefined;

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    usage.report(threadId, { events, loading, error });
  }, [usage, threadId, events, loading, error]);

  useEffect(() => () => usage.forget(threadId), [usage, threadId]);

  useEffect(() => {
    onEntries(entries);
  }, [onEntries, entries]);

  useEffect(() => () => onEntries(noEntries), [onEntries]);

  useEffect(() => {
    if (!readKey || marked.current === readKey) return;
    marked.current = readKey;
    void desktop
      .navigate({ type: "set-thread-read", missionId: mission.id, threadId, read: true })
      .catch(() => toast.error("Couldn't mark this conversation as read."));
  }, [readKey, mission.id, threadId]);

  async function stop() {
    if (!active || connectionLost || thread.loading || thread.error || cancelling.current) return;

    cancelling.current = true;
    setStopping(true);
    setStopError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () => desktop.cancelRun(mission.id, threadId),
        catch: (failure) => failure,
      }).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            if (mounted.current) setStopError(userMessage(failure));
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            cancelling.current = false;

            if (mounted.current) setStopping(false);
          }),
        ),
      ),
    );
  }

  return (
    <>
      <span role="status" className="sr-only">
        {thread.loading
          ? "Restoring conversation…"
          : thread.approvals.length > 0
            ? statusLabels["awaiting-approval"]
            : statusLabels[thread.status]}
      </span>
      <MissionThread
        mission={mission}
        project={project}
        threadId={threadId}
        thread={thread}
        stop={stop}
        stopping={stopping}
        stopReason={stopReason}
        stopError={stopError}
      />
    </>
  );
}
