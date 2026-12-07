import { IconAgents } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgents";
import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconBubbles } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbles";
import { IconChecklist } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChecklist";
import { IconChevronLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronLeft";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconCrossSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossSmall";
import { IconDifferenceModified } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDifferenceModified";
import { IconForkCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconForkCode";
import type {
  Bot,
  Mission,
  MissionTaskSummary,
  Project,
  Session,
  TerminalSession,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useState, type ComponentType, type ReactNode } from "react";

import { missionStatus, MissionStatusIcon } from "../../../entities/mission";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { forgeCopy } from "../../../shared/lib/forge-copy";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import { AgentAvatar } from "../../../shared/ui/agent-avatar";
import type { Delegation, ThreadProjection } from "../model/thread-projection";
import { useMissionPrompt } from "../model/use-mission-prompt";
import { missionForge, useMissionPullRequests } from "../model/use-mission-pull-requests";
import {
  activityHandOffs,
  agentIdentity,
  handOffAgents,
  HandOffConversation,
  handOffStatus,
  OpenConversationContext,
  taskWorkStatus,
  WorkStatus,
} from "./AgentTraces";
import { MissionChanges } from "./MissionChanges";
import { MissionPullRequestPage } from "./MissionPullRequestPage";
import { MissionPullRequests } from "./MissionPullRequests";
import { MissionTerminal } from "./MissionTerminal";

export const missionPanels = ["activity", "changes", "terminal"] as const;

export type MissionPanel = (typeof missionPanels)[number];

const panelCopy: Record<
  MissionPanel,
  { title: string; Icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }
> = {
  activity: { title: "Activity", Icon: IconChecklist },
  changes: { title: "Changes", Icon: IconDifferenceModified },
  terminal: { title: "Terminal", Icon: IconConsole },
};

// SAFETY: a narrow rail on the mission's right edge holds one button per side panel; only one panel shows at a time, and pressing the open one closes it.
export function MissionRail({
  panel,
  counts,
  onPanelChange,
}: {
  panel: MissionPanel | null;
  counts: Partial<Record<MissionPanel, number>>;
  onPanelChange(panel: MissionPanel | null): void;
}) {
  return (
    <nav
      aria-label="Side panels"
      className="flex shrink-0 flex-col items-center gap-1 border-l px-1.5 py-2"
    >
      {missionPanels.map((id) => {
        const { title, Icon } = panelCopy[id];
        const count = counts[id];
        const pressed = panel === id;

        return (
          <Button
            key={id}
            type="button"
            variant={pressed ? "secondary" : "ghost"}
            size="icon"
            aria-pressed={pressed}
            aria-label={count ? `${title}, ${count}` : title}
            title={title}
            className="relative"
            onClick={() => onPanelChange(pressed ? null : id)}
          >
            <Icon aria-hidden />
            {count ? (
              <span
                aria-hidden="true"
                className="absolute -top-1 -right-1 min-w-4 rounded-full border bg-background px-1 text-xs leading-3.5 font-medium text-muted-foreground tabular-nums"
              >
                {count}
              </span>
            ) : null}
          </Button>
        );
      })}
    </nav>
  );
}

function SidePanel({
  label,
  header,
  onClose,
  children,
}: {
  label: string;
  header: ReactNode;
  onClose(): void;
  children: ReactNode;
}) {
  return (
    <aside aria-label={label} className="flex w-2/5 max-w-xl min-w-80 shrink-0 flex-col border-l">
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-3">
        {header}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Close ${label}`}
          className="ml-auto"
          onClick={onClose}
        >
          <IconCrossSmall aria-hidden="true" />
        </Button>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </aside>
  );
}

function PanelTitle({ panel, count }: { panel: MissionPanel; count?: number }) {
  const { title, Icon } = panelCopy[panel];

  return (
    <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      {title}
      {count ? <span className="text-xs text-muted-foreground tabular-nums">{count}</span> : null}
    </h2>
  );
}

export type ActivityState = {
  tasks: MissionTaskSummary[];
  conversations: Delegation[];
  subMissions: Mission[];
};

// SAFETY: Activity follows the conversation shown: the agents it talked to, in the order they were asked, and the Missions this Mission started.
export function missionActivity(
  entries: ThreadProjection["entries"],
  mission: Mission,
  missions: ReadonlyArray<Mission>,
  tasks: ReadonlyArray<MissionTaskSummary>,
  threadId: string | undefined,
): ActivityState {
  return {
    // SAFETY: the tasks this conversation handed off, in the order they were created.
    tasks: tasks.filter(
      (task) => task.missionId === mission.id && task.creatorThreadId === threadId,
    ),
    conversations: entries.flatMap((entry) =>
      entry.kind === "delegation"
        ? [entry]
        : entry.kind === "activity"
          ? activityHandOffs(entry)
          : [],
    ),
    subMissions: missions.filter((item) => item.parentMissionId === mission.id),
  };
}

export function ActivityPanel({
  activity,
  selected,
  agentLabel,
  bots,
  onSelect,
  onClose,
}: {
  activity: ActivityState;
  selected: string | null;
  agentLabel: string;
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>;
  onSelect(id: string | null): void;
  onClose(): void;
}) {
  const { view } = useDesktopState();
  const openConversation = useContext(OpenConversationContext);
  const [pending, setPending] = useState<string>();
  const [taskError, setTaskError] = useState<string>();

  async function act(taskId: string, work: () => Promise<void>) {
    setPending(taskId);
    setTaskError(undefined);

    try {
      await work();
    } catch (cause) {
      setTaskError(userMessage(cause));
    } finally {
      setPending(undefined);
    }
  }

  const opened = activity.conversations.find((delegation) => delegation.id === selected);

  if (opened) {
    const agents = handOffAgents(opened, agentLabel, bots);

    return (
      <SidePanel
        label="Agent conversation"
        onClose={onClose}
        header={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Back to Activity"
              onClick={() => onSelect(null)}
            >
              <IconChevronLeft aria-hidden="true" />
            </Button>
            <PairedAvatars agents={agents} />
            <h2 className="min-w-0 truncate text-sm font-medium" title={opened.mission}>
              {opened.mission}
            </h2>
            <WorkStatus status={handOffStatus(opened)} />
          </>
        }
      >
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-3">
            <HandOffConversation delegation={opened} agentLabel={agentLabel} bots={bots} />
          </div>
        </ScrollArea>
      </SidePanel>
    );
  }

  const count = activity.tasks.length + activity.conversations.length + activity.subMissions.length;
  const running = (missionId: string) =>
    view.status === "ready" &&
    view.snapshot.activity.some((entry) => entry.missionId === missionId);

  return (
    <SidePanel label="Activity" onClose={onClose} header={<PanelTitle panel="activity" />}>
      {count === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing handed off yet</EmptyTitle>
            <EmptyDescription>
              Tasks, conversations between agents and the missions this one starts show up here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-5 p-3">
            {activity.tasks.length > 0 && (
              <ActivitySection title="Tasks" count={activity.tasks.length} Icon={IconChecklist}>
                {activity.tasks.map((task) => {
                  const agent = agentIdentity(task.assignee, agentLabel, bots);
                  const status = taskWorkStatus(task);
                  // SAFETY: a running task stops its run; a queued or interrupted one stops before it starts.
                  const live =
                    task.status === "running" ||
                    task.status === "awaiting-approval" ||
                    task.status === "ready";

                  const restartable =
                    task.status === "stopped" ||
                    task.status === "failed" ||
                    (task.status === "ready" && task.interrupted);

                  return (
                    <li key={task.id} className="flex min-w-0 items-center gap-1 pr-2">
                      <button
                        type="button"
                        aria-label={`Open task ${task.title}`}
                        onClick={() => openConversation(task.threadId)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                      >
                        <AgentAvatar avatar={agent.avatar} className="size-5 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium" title={task.title}>
                            {task.title}
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="truncate">{agent.name} ·</span>
                            <WorkStatus status={status} />
                          </span>
                        </span>
                      </button>
                      {live && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          aria-label={`Stop task ${task.title}`}
                          disabled={pending === task.id}
                          onClick={() =>
                            void act(task.id, () =>
                              desktop.cancelRun(task.missionId, task.threadId),
                            )
                          }
                        >
                          Stop
                        </Button>
                      )}
                      {restartable && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          aria-label={`Restart task ${task.title}`}
                          disabled={pending === task.id}
                          onClick={() =>
                            void act(task.id, () => desktop.restartTask(task.missionId, task.id))
                          }
                        >
                          Restart
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ActivitySection>
            )}
            {taskError && (
              <p role="alert" className="text-sm text-destructive">
                {taskError}
              </p>
            )}
            {activity.subMissions.length > 0 && (
              <ActivitySection
                title="Sub-missions"
                count={activity.subMissions.length}
                Icon={IconForkCode}
              >
                {activity.subMissions.map((started) => {
                  const status = missionStatus(running(started.id));

                  return (
                    <li key={started.id}>
                      <Link
                        to="/missions/$missionId"
                        params={{ missionId: started.id }}
                        className="flex min-w-0 items-center gap-3 px-3 py-2.5 outline-none hover:bg-accent focus-visible:bg-accent"
                      >
                        <IconForkCode aria-hidden="true" className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{started.name}</span>
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <MissionStatusIcon status={status} />
                            {status}
                          </span>
                        </span>
                        <IconArrowUpRight
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ActivitySection>
            )}
            {activity.conversations.length > 0 && (
              <ActivitySection
                title="Agent conversations"
                count={activity.conversations.length}
                Icon={IconBubbles}
              >
                {activity.conversations.map((delegation) => {
                  const agents = handOffAgents(delegation, agentLabel, bots);

                  return (
                    <li key={delegation.id}>
                      <button
                        type="button"
                        onClick={() => onSelect(delegation.id)}
                        className="flex w-full min-w-0 cursor-pointer items-center gap-3 px-3 py-2.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                      >
                        <PairedAvatars agents={agents} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {agents
                              ? `${agents.requester.name} → ${agents.agent.name}`
                              : "Delegated mission"}
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="min-w-0 truncate">“{delegation.mission}”</span>
                            <WorkStatus status={handOffStatus(delegation)} />
                          </span>
                        </span>
                        <IconChevronRight
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </button>
                    </li>
                  );
                })}
              </ActivitySection>
            )}
          </div>
        </ScrollArea>
      )}
    </SidePanel>
  );
}

function ActivitySection({
  title,
  count,
  Icon,
  children,
}: {
  title: string;
  count: number;
  Icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon aria-hidden className="size-3.5" />
        {title}
        <span className="tabular-nums">{count}</span>
      </h3>
      <ul className="divide-y overflow-hidden rounded-lg border">{children}</ul>
    </section>
  );
}

function PairedAvatars({ agents }: { agents: ReturnType<typeof handOffAgents> }) {
  if (!agents) return <IconAgents aria-hidden="true" className="size-5 shrink-0" />;

  return (
    <span aria-hidden="true" className="flex shrink-0 items-center -space-x-1">
      <AgentAvatar avatar={agents.requester.avatar} className="size-5" />
      <AgentAvatar avatar={agents.agent.avatar} className="size-5" />
    </span>
  );
}

export function ChangesPanel({
  mission,
  project,
  sessions,
  count,
  revision,
  threadId,
  onPromptSent,
  onClose,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
  count: number | undefined;
  revision: string;
  // SAFETY: the conversation shown, which a pull request's "fix with the agent" actions write to; undefined for a Mission without one.
  threadId: string | undefined;
  onPromptSent(): void;
  onClose(): void;
}) {
  const { view } = useDesktopState();
  const prompt = useMissionPrompt(mission, threadId ?? mission.id, {
    loading: false,
    error: undefined,
    status:
      (view.status === "ready"
        ? view.snapshot.activity.find((entry) => entry.threadId === threadId)?.status
        : undefined) ?? "idle",
  });

  const [repositoryId, setRepositoryId] = useState<string | null>(null);
  const [pullRequest, setPullRequest] = useState(false);
  const workspaces = workspacesKey(mission);
  const pullRequests = useMissionPullRequests(mission);
  const request = forgeCopy(
    missionForge(mission, project?.repositories ?? [], pullRequests.pullRequests),
  ).Request;

  // SAFETY: opening Changes reads the branch's change request again, like the Git changes below it, so commits made since the last look show up.
  useEffect(() => {
    if (workspaces) usePullRequestStore.getState().load(mission.id, workspaces, 0);
  }, [mission.id, workspaces]);

  if (pullRequest)
    return (
      <SidePanel
        label={request}
        onClose={onClose}
        header={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Back to Changes"
              onClick={() => setPullRequest(false)}
            >
              <IconChevronLeft aria-hidden="true" />
            </Button>
            <h2 className="text-sm font-medium">{request}</h2>
          </>
        }
      >
        <MissionPullRequestPage
          mission={mission}
          project={project}
          prompt={threadId ? prompt : undefined}
          onPromptSent={onPromptSent}
        />
      </SidePanel>
    );

  return (
    <SidePanel
      label="Changes"
      onClose={onClose}
      header={<PanelTitle panel="changes" count={count} />}
    >
      {mission.workspaces.length > 0 && (
        <div className="shrink-0 px-3 pt-3 empty:hidden">
          <MissionPullRequests
            mission={mission}
            project={project}
            prompt={threadId ? prompt : undefined}
            onDetails={() => setPullRequest(true)}
          />
        </div>
      )}
      <MissionChanges
        mission={mission}
        project={project}
        sessions={sessions.filter((session) => session.kind === "diff")}
        selected={repositoryId}
        revision={revision}
        onSelect={setRepositoryId}
        onShowPullRequest={() => setPullRequest(true)}
      />
    </SidePanel>
  );
}

// SAFETY: a Mission has one terminal per workspace; the panel shows its latest Session and opens a new one when there is none or the shell has exited.
export function TerminalPanel({
  mission,
  project,
  sessions,
  onClose,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
  onClose(): void;
}) {
  const { refresh } = useDesktopState();
  const [chosen, setChosen] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string>();
  const owned = (id: string | null | undefined) =>
    mission.workspaces.some((workspace) => workspace.repositoryId === id);

  const latest = sessions.findLast(
    (item): item is TerminalSession => item.kind === "terminal" && owned(item.repositoryId),
  );

  // SAFETY: a Mission with several workspaces opens no shell until one is chosen; afterwards the panel shows the latest terminal's workspace.
  const repositoryId = owned(chosen)
    ? chosen!
    : (latest?.repositoryId ??
      (mission.workspaces.length === 1 ? mission.workspaces[0]!.repositoryId : undefined));

  const session = sessions.findLast(
    (item): item is TerminalSession =>
      item.kind === "terminal" && item.repositoryId === repositoryId,
  );

  const repositoryName = (id: string) =>
    project?.repositories.find((repository) => repository.id === id)?.name ?? id;

  async function open() {
    if (!repositoryId || opening) return;
    setOpening(true);
    setError(undefined);

    try {
      await desktop.openTerminal({
        type: "open-terminal",
        missionId: mission.id,
        repositoryId,
        cols: 80,
        rows: 24,
      });

      await refresh();
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setOpening(false);
    }
  }

  return (
    <SidePanel
      label="Terminal"
      onClose={onClose}
      header={
        <>
          <PanelTitle panel="terminal" />
          {mission.workspaces.length > 1 && (
            <Select
              value={repositoryId ?? null}
              onValueChange={(value: string | null) => setChosen(value)}
              items={mission.workspaces.map((workspace) => ({
                value: workspace.repositoryId,
                label: repositoryName(workspace.repositoryId),
              }))}
            >
              <SelectTrigger size="sm" aria-label="Workspace for Terminal">
                <SelectValue placeholder="Choose a workspace" />
              </SelectTrigger>
              <SelectContent>
                {mission.workspaces.map((workspace) => (
                  <SelectItem key={workspace.repositoryId} value={workspace.repositoryId}>
                    {repositoryName(workspace.repositoryId)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </>
      }
    >
      {!repositoryId ? (
        <p className="p-3 text-sm text-muted-foreground">
          {mission.workspaces.length === 0
            ? "This mission has no prepared workspace. A terminal needs a Repository workspace."
            : "Choose a workspace before opening a terminal."}
        </p>
      ) : (
        <MissionTerminal
          key={repositoryId}
          session={session}
          opening={opening}
          error={error}
          onOpen={() => void open()}
        />
      )}
    </SidePanel>
  );
}
