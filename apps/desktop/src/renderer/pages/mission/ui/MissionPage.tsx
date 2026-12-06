import {
  chefAgentLabel,
  isMissionUnread,
  isThreadUnread,
  type Mission,
  type Project,
  type Session,
} from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Input } from "@chef/ui/components/input";
import { Link } from "@tanstack/react-router";
import { Effect } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useAccountModels } from "../../../features/select-model";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import {
  useMissionThreadUsage,
  useMissionUsageTotal,
  type MissionThreadUsage,
} from "../model/mission-thread-usage";
import { useThread, type ThreadState } from "../model/use-thread";
import { refreshMissionWorkspaces } from "../model/workspace-refresh";
import { ActivityLinkContext, OpenConversationContext } from "./AgentTraces";
import { missionConversations, MissionHeader } from "./MissionHeader";
import {
  ActivityPanel,
  ChangesPanel,
  missionActivity,
  MissionRail,
  TerminalPanel,
  type MissionPanel,
} from "./MissionPanels";
import { MissionThread } from "./MissionThread";
import { MissionUsage } from "./MissionUsage";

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
        <ThinkingShimmer>Loading mission…</ThinkingShimmer>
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

// SAFETY: a Mission shows one conversation at a time; tools open one at a time in the side panel on the right.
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

  const conversations = missionConversations(mission, snapshot?.threads ?? [], activity);
  const [chosen, setChosen] = useState(
    () => conversations.toSorted((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))[0]?.id,
  );

  const threadId = mission.harnessId
    ? (conversations.find((conversation) => conversation.id === chosen) ?? conversations[0])?.id
    : undefined;

  const [panel, setPanel] = useState<MissionPanel | null>(null);
  const [handOff, setHandOff] = useState<string | null>(null);
  const usage = useMissionThreadUsage();
  const revision = activity.map((entry) => `${entry.threadId}:${entry.status}`).join();
  const changed = useChangedFileCount(mission, revision);
  const [entries, setEntries] = useState<ThreadState["entries"]>(noEntries);
  const handOffs = missionActivity(
    entries,
    mission,
    snapshot?.missions ?? [],
    snapshot?.tasks ?? [],
    threadId,
  );

  useEffect(() => {
    void refreshMissionWorkspaces(mission.id, false)?.catch(() => undefined);
  }, [mission.id]);

  const openActivity = useMemo(
    () => (itemId?: string) => {
      setPanel("activity");
      setHandOff(itemId ?? null);
    },
    [],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <MissionHeader
        mission={mission}
        project={project}
        active={activity.length > 0}
        conversations={conversations}
        conversationId={threadId ?? null}
        onConversationChange={setChosen}
        details={
          <>
            {mission.workspaces.length > 0 && (
              <MissionWorkspaces mission={mission} project={project} />
            )}
            {mission.harnessId && <MissionCost mission={mission} usage={usage} />}
          </>
        }
      />
      <OpenConversationContext value={setChosen}>
        <div className="flex min-h-0 min-w-0 flex-1">
          <ActivityLinkContext value={openActivity}>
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
                    This mission only holds terminal Sessions. Open its Terminal or Changes on the
                    right.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </ActivityLinkContext>
          {conversations
            .filter((conversation) => mission.harnessId && conversation.id !== threadId)
            .map((conversation) => (
              <ThreadUsage
                key={conversation.id}
                missionId={mission.id}
                threadId={conversation.id}
                usage={usage}
              />
            ))}
          {panel === "activity" && (
            <ActivityPanel
              activity={handOffs}
              selected={handOff}
              agentLabel={chefAgentLabel}
              bots={snapshot?.bots ?? []}
              onSelect={setHandOff}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === "changes" && (
            <ChangesPanel
              mission={mission}
              project={project}
              sessions={sessions}
              count={changed}
              revision={revision}
              threadId={threadId}
              onPromptSent={() => setPanel(null)}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === "terminal" && (
            <TerminalPanel
              mission={mission}
              project={project}
              sessions={sessions}
              onClose={() => setPanel(null)}
            />
          )}
          <MissionRail
            panel={panel}
            counts={{
              activity: handOffs.conversations.length + handOffs.subMissions.length,
              changes: changed,
            }}
            onPanelChange={(next) => {
              setPanel(next);
              setHandOff(null);
            }}
          />
        </div>
      </OpenConversationContext>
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

function MissionCost({ mission, usage }: { mission: Mission; usage: MissionThreadUsage }) {
  const catalog = useAccountModels(mission.agentAccountId);
  const total = useMissionUsageTotal(usage);

  return (
    <MissionUsage
      usage={total.usage}
      modelNames={new Map(catalog.all.map((model) => [model.id, model.name]))}
      loading={total.loading}
      error={total.error}
    />
  );
}

// SAFETY: the Mission's cost counts every conversation, so the ones not shown still load their history to report it.
function ThreadUsage({
  missionId,
  threadId,
  usage,
}: {
  missionId: string;
  threadId: string;
  usage: MissionThreadUsage;
}) {
  const { events, loading, error } = useThread(missionId, threadId);

  useEffect(() => {
    usage.report(threadId, { events, loading, error });
  }, [usage, threadId, events, loading, error]);

  useEffect(() => () => usage.forget(threadId), [usage, threadId]);

  return null;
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
          ? "Restoring thread…"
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

function MissionWorkspaces({ mission, project }: { mission: Mission; project: Project | null }) {
  const { connectionLost } = useDesktopState();
  const repositories = project?.repositories ?? [];
  const [refresh, setRefresh] = useState(0);
  const forceRefresh = useRef(false);
  const [inspection, setInspection] = useState<{
    pending: boolean;
    error?: string;
    source?: "request" | "service";
  }>({ pending: true });

  useEffect(() => {
    if (connectionLost)
      setInspection((current) => (current.source === "service" ? { pending: false } : current));
  }, [connectionLost, inspection.source]);

  useEffect(() => {
    let current = true;
    const refreshing = refreshMissionWorkspaces(mission.id, forceRefresh.current);
    forceRefresh.current = false;

    if (!refreshing) {
      setInspection((state) => (state.pending ? { pending: false } : state));

      return;
    }

    setInspection({ pending: true });
    void refreshing.then(
      () => {
        if (current) setInspection({ pending: false });
      },
      (failure) => {
        if (current)
          setInspection({
            pending: false,
            error: userMessage(failure),
            source: failure instanceof RequestError ? "request" : "service",
          });
      },
    );

    return () => {
      current = false;
    };
  }, [mission.id, refresh]);

  const showError =
    Boolean(inspection.error) && (inspection.source === "request" || !connectionLost);

  return (
    <section aria-label="Mission workspaces" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Workspaces</h2>
        <Button
          variant="outline"
          size="sm"
          aria-label="Refresh"
          aria-busy={inspection.pending}
          disabled={inspection.pending || connectionLost}
          onClick={() => {
            forceRefresh.current = true;
            setRefresh((value) => value + 1);
          }}
        >
          {inspection.pending ? "Refreshing…" : "Refresh"}
        </Button>
      </div>
      {mission.mode === "checkout" && (
        <Alert role="note">
          <AlertTitle>Existing checkout</AlertTitle>
          <AlertDescription>
            Changes affect the existing checkout directly, including uncommitted files. Opening this
            Mission does not discard or stage existing changes.
          </AlertDescription>
        </Alert>
      )}
      {showError && (
        <Alert variant="destructive">
          <AlertTitle>Unable to refresh workspaces</AlertTitle>
          <AlertDescription>
            <p>{inspection.error}</p>
            <p>
              {inspection.source === "request"
                ? "The last known branch is retained. Check the checkout location, then use Refresh again."
                : "The last known branch is retained. Check the local service, then try Refresh again."}
            </p>
          </AlertDescription>
        </Alert>
      )}
      <dl aria-label="Repository workspaces" className="grid min-w-0 gap-4 text-xs">
        {mission.workspaces.map((workspace) => {
          const repositoryName =
            repositories.find((item) => item.id === workspace.repositoryId)?.name ?? "Repository";

          return (
            <div key={workspace.repositoryId} className="min-w-0 space-y-2">
              {(
                [
                  ["Repository", repositoryName],
                  ["Branch", workspace.branch ?? "Detached HEAD"],
                  ["Mode", mission.mode === "checkout" ? "Existing checkout" : "New worktree"],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex min-w-0 justify-between gap-3">
                  <dt className="shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-all text-right">{value}</dd>
                </div>
              ))}
              <Input
                readOnly
                aria-label={`Workspace path for ${repositoryName}`}
                title="Select this path, then press Command+C or Control+C to copy."
                value={workspace.workspacePath}
                onFocus={(event) => event.currentTarget.select()}
              />
            </div>
          );
        })}
      </dl>
    </section>
  );
}
