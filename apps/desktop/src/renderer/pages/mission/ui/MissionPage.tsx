import {
  isMissionUnread,
  isThreadUnread,
  type Mission,
  type Project,
  type Session,
} from "@chef/domain";
import { Effect } from "effect";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type Ref } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useKeepsTab, useUnsent } from "../../../shared/model";
import type { FileOpener } from "../../../shared/ui/mention-opener";
import { ActivityLinkContext, useThread, type ThreadState } from "../../../widgets/chat-transcript";
import { useFileExplorer } from "../model/file-explorer";
import { useMissionThreadUsage, type MissionThreadUsage } from "../model/mission-thread-usage";
import { refreshMissionWorkspaces } from "../model/workspace-refresh";
import { FileViewer } from "./FileViewer";
import { MissionHeaderArea } from "./MissionHeaderArea";
import {
  MissionContentView,
  MissionLoadingView,
  MissionNotFoundView,
  MissionScreenView,
  NoConversationView,
  RunStatusView,
} from "./MissionPageView";
import { missionActivity, MissionSidebar } from "./MissionSidebar";
import { MissionThread, type MissionThreadHandle } from "./MissionThread";

const noEntries: ThreadState["entries"] = [];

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

  if (view.status !== "ready") return <MissionLoadingView />;

  const mission = view.snapshot.missions.find((item) => item.id === missionId);
  const project =
    mission?.projectId === null
      ? null
      : view.snapshot.projects.find((item) => item.id === mission?.projectId);

  if (!mission || project === undefined) return <MissionNotFoundView />;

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
  const openFile = explorer.open;
  const conversation = useRef<MissionThreadHandle>(null);

  useKeepsTab("workspace", explorer.opened !== null || terminal || (sidebar && tab !== "activity"));

  const fileOpener = useCallback<FileOpener>(
    ({ repositoryId, path }) =>
      mission.workspaces.some((workspace) => workspace.repositoryId === repositoryId)
        ? () => openFile({ repositoryId, path })
        : undefined,
    [mission.workspaces, openFile],
  );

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

  function addToMessage(block: string) {
    explorer.close();
    conversation.current?.addBlock(block);
  }

  function closeFile() {
    explorer.close();
    document
      .getElementById(sidebarId)
      ?.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]')
      ?.focus();
  }

  return (
    <ActivityLinkContext value={openActivity}>
      <MissionScreenView
        header={
          <MissionHeaderArea
            mission={mission}
            project={project}
            usage={usage}
            sidebarId={sidebarId}
            sidebarOpen={sidebar}
            onSidebarOpenChange={setSidebar}
          />
        }
        sidebar={
          sidebar && (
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
              entries={entries}
              selected={handOff}
              onSelect={setHandOff}
              changed={changed}
              explorer={explorer}
              revision={revision}
              threadId={threadId}
              onPromptSent={() => setSidebar(false)}
              onAddToMessage={addToMessage}
            />
          )
        }
      >
        <MissionContentView
          covered={explorer.opened !== null}
          file={
            explorer.opened && (
              <FileViewer
                key={`${explorer.opened.repositoryId}:${explorer.opened.path}`}
                mission={mission}
                opened={explorer.opened}
                version={explorer.version}
                onSaved={explorer.saved}
                onClose={closeFile}
              />
            )
          }
        >
          {threadId ? (
            <ConversationPane
              key={threadId}
              ref={conversation}
              mission={mission}
              project={project}
              threadId={threadId}
              usage={usage}
              onEntries={setEntries}
              fileOpener={fileOpener}
            />
          ) : (
            <NoConversationView archived={archived} />
          )}
        </MissionContentView>
      </MissionScreenView>
    </ActivityLinkContext>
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
  ref,
  mission,
  project,
  threadId,
  usage,
  onEntries,
  fileOpener,
}: {
  ref: Ref<MissionThreadHandle>;
  mission: Mission;
  project: Project | null;
  threadId: string;
  usage: MissionThreadUsage;
  onEntries(entries: ThreadState["entries"]): void;
  fileOpener: FileOpener;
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
      <RunStatusView
        status={
          thread.loading
            ? "restoring"
            : thread.approvals.length > 0
              ? "awaiting-approval"
              : thread.status
        }
      />
      <MissionThread
        ref={ref}
        mission={mission}
        project={project}
        threadId={threadId}
        thread={thread}
        stop={stop}
        stopping={stopping}
        stopReason={stopReason}
        stopError={stopError}
        fileOpener={fileOpener}
      />
    </>
  );
}
