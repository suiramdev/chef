import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { type Delegation, type ThreadProjection } from "@chef/client-runtime/thread-projection";
import type { Bot, Mission, Project, Session, TerminalSession } from "@chef/domain";
import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { type ReactNode, useEffect, useState } from "react";

import { missionStatus } from "../../../entities/mission";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import {
  type AddedMissionTab,
  MissionBadges,
  PluginPart,
  PluginServerNotice,
  usePluginHost,
  usePluginMission,
} from "../../../shared/plugins";
import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import {
  ActivityLog,
  DelegatedRunSteps,
  isLogged,
  WorkStatus,
} from "../../../widgets/chat-transcript";
import type { FileExplorer } from "../model/file-explorer";
import { useMissionPrompt } from "../model/use-mission-prompt";
import { missionForge, useMissionPullRequests } from "../model/use-mission-pull-requests";
import { MissionChanges } from "./MissionChanges";
import { MissionFiles } from "./MissionFiles";
import { MissionPullRequestPage } from "./MissionPullRequestPage";
import { MissionPullRequests } from "./MissionPullRequests";
import { MissionPullRequestWatch } from "./MissionPullRequestWatch";
import {
  ActivityListView,
  ActivitySectionView,
  CountedTabView,
  DelegationDetailView,
  DelegationItemView,
  MissionSidebarView,
  MissionTabPanelView,
  NoActivityView,
  NoTerminalView,
  PluginTabContentView,
  PluginTabFailureView,
  PullRequestCardsView,
  PullRequestDetailView,
  PullRequestWatchBarView,
  StartedMissionItemView,
  TerminalPanelView,
  TerminalToggleView,
  TerminalWorkspaceSelectView,
} from "./MissionSidebarView";
import { MissionTerminal } from "./MissionTerminal";

type MissionSidebarTab = {
  readonly id: string;
  readonly title: string;
  readonly count?: number;
  readonly content: ReactNode;
};

export function MissionSidebar({
  id,
  mission,
  project,
  sessions,
  tab,
  onTabChange,
  terminal,
  onTerminalChange,
  activity,
  selected,
  onSelect,
  changed,
  explorer,
  revision,
  threadId,
  entries,
  onPromptSent,
  onAddToMessage,
}: {
  entries: ThreadProjection["entries"];
  id: string;
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
  tab: string;
  onTabChange(tab: string): void;
  terminal: boolean;
  onTerminalChange(open: boolean): void;
  activity: ActivityState;
  selected: string | null;
  onSelect(id: string | null): void;
  changed: number | undefined;
  explorer: FileExplorer;
  revision: string;
  threadId: string | undefined;
  onPromptSent(): void;
  onAddToMessage(block: string): void;
}) {
  const archived = mission.archivedAt !== null;
  const terminalOpen = terminal && !archived;
  const handedOff = activity.delegations.length + activity.startedMissions.length;
  const { view } = useDesktopState();
  const [toggled, setToggled] = useState(false);
  const toggleTerminal = (open: boolean) => {
    setToggled(true);
    onTerminalChange(open);
  };

  const { missionTabs } = usePluginHost((state) => state.additions);
  const tabs: ReadonlyArray<MissionSidebarTab> = [
    {
      id: "activity",
      title: "Activity",
      count: handedOff,
      content: (
        <Activity
          mission={mission}
          entries={entries}
          activity={activity}
          selected={selected}
          bots={view.status === "ready" ? view.snapshot.bots : []}
          onSelect={onSelect}
        />
      ),
    },
    {
      id: "changes",
      title: "Changes",
      count: changed,
      content: (
        <Changes
          mission={mission}
          project={project}
          sessions={sessions}
          revision={revision}
          threadId={threadId}
          onPromptSent={onPromptSent}
        />
      ),
    },
    {
      id: "files",
      title: "Files",
      content: <MissionFiles mission={mission} project={project} explorer={explorer} />,
    },
    ...missionTabs.map((added) => ({
      id: added.key,
      title: added.title,
      content: <PluginMissionTab tab={added} mission={mission} />,
    })),
  ];

  const shown = tabs.find((item) => item.id === tab)?.id ?? "activity";

  return (
    <MissionSidebarView
      id={id}
      shown={shown}
      onTabChange={onTabChange}
      tabs={tabs.map((item) => (
        <CountedTabView key={item.id} value={item.id} title={item.title} count={item.count} />
      ))}
      terminal={
        terminalOpen && (
          <MissionTerminals
            mission={mission}
            project={project}
            sessions={sessions}
            toggled={toggled}
            onAddToMessage={onAddToMessage}
            onClose={() => toggleTerminal(false)}
          />
        )
      }
      terminalToggle={
        !archived &&
        !terminalOpen && (
          <TerminalToggleView open={false} focused={toggled} onOpenChange={toggleTerminal} />
        )
      }
    >
      {tabs.map((item) => (
        <MissionTabPanelView key={item.id} value={item.id}>
          {item.content}
        </MissionTabPanelView>
      ))}
    </MissionSidebarView>
  );
}

function PluginMissionTab({ tab, mission }: { tab: AddedMissionTab; mission: Mission }) {
  const Content = tab.component;
  const shown = usePluginMission(mission);

  return (
    <>
      <PluginServerNotice plugin={tab.plugin} />
      <PluginPart
        onFailure={tab.onFailure}
        fallback={<PluginTabFailureView title={tab.title} pluginName={tab.pluginName} />}
      >
        <PluginTabContentView>
          <Content mission={shown} />
        </PluginTabContentView>
      </PluginPart>
    </>
  );
}

export type ActivityState = {
  delegations: Delegation[];
  startedMissions: Mission[];
};

export function missionActivity(
  entries: ThreadProjection["entries"],
  mission: Mission,
  missions: ReadonlyArray<Mission>,
): ActivityState {
  return {
    delegations: entries.flatMap((entry): Delegation[] => {
      if (entry.kind === "delegation") return [entry];
      if (entry.kind !== "activity") return [];

      return entry.steps.flatMap((step) =>
        step.kind === "entry" && step.entry.kind === "delegation" ? [step.entry] : [],
      );
    }),
    startedMissions: missions.filter(
      (item) => item.startedFrom?.type === "mission" && item.startedFrom.missionId === mission.id,
    ),
  };
}

function Activity({
  mission,
  entries,
  activity,
  selected,
  bots,
  onSelect,
}: {
  mission: Mission;
  entries: ThreadProjection["entries"];
  activity: ActivityState;
  selected: string | null;
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "avatar">>;
  onSelect(id: string | null): void;
}) {
  const { view } = useDesktopState();
  const opened = activity.delegations.find((delegation) => delegation.id === selected);

  if (opened) {
    return (
      <DelegationDetailView
        subagent={opened.subagent}
        mission={opened.mission}
        status={<WorkStatus status={opened.status} />}
        onBack={() => onSelect(null)}
      >
        <DelegatedRunSteps delegation={opened} />
      </DelegationDetailView>
    );
  }

  const owner = bots.find((bot) => bot.id === mission.ownerBotId);
  const logged = entries.some(isLogged);
  const count = activity.delegations.length + activity.startedMissions.length;

  const running = (missionId: string) =>
    view.status === "ready" &&
    view.snapshot.activity.some((entry) => entry.missionId === missionId);

  return (
    <>
      {count === 0 && !logged ? (
        <NoActivityView />
      ) : (
        <ActivityListView>
          {activity.startedMissions.length > 0 && (
            <ActivitySectionView
              title="Started missions"
              count={activity.startedMissions.length}
              Icon={IconGitFork}
            >
              {activity.startedMissions.map((started) => {
                return (
                  <StartedMissionItemView
                    key={started.id}
                    missionId={started.id}
                    name={started.name}
                    status={missionStatus(running(started.id))}
                    badges={<MissionBadges mission={started} />}
                    avatar={
                      started.ownerBotId === null ? undefined : (
                        <AgentAvatar
                          avatar={botAvatarById(bots, started.ownerBotId)}
                          className="size-4 shrink-0"
                        />
                      )
                    }
                  />
                );
              })}
            </ActivitySectionView>
          )}
          {[
            { subagent: true, title: "Sub-agents", noun: "Sub-agent" },
            { subagent: false, title: "Delegated missions", noun: "Delegated mission" },
          ].map(({ subagent, title, noun }) => {
            const listed = activity.delegations.filter(
              (delegation) => delegation.subagent === subagent,
            );

            return listed.length > 0 ? (
              <ActivitySectionView
                key={title}
                title={title}
                count={listed.length}
                Icon={IconAgentTeam}
              >
                {listed.map((delegation) => (
                  <DelegationItemView
                    key={delegation.id}
                    noun={noun}
                    mission={delegation.mission}
                    status={<WorkStatus status={delegation.status} />}
                    onOpen={() => onSelect(delegation.id)}
                  />
                ))}
              </ActivitySectionView>
            ) : null;
          })}
          <ActivityLog
            entries={entries}
            missionId={mission.id}
            answerer={owner ? { botId: owner.id, name: owner.name } : null}
            bots={bots}
          />
        </ActivityListView>
      )}
    </>
  );
}

function Changes({
  mission,
  project,
  sessions,
  revision,
  threadId,
  onPromptSent,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
  revision: string;
  threadId: string | undefined;
  onPromptSent(): void;
}) {
  const prompt = useMissionPrompt(mission, threadId ?? mission.id, {
    loading: false,
    error: undefined,
  });

  const [repositoryId, setRepositoryId] = useState<string | null>(null);
  const [pullRequest, setPullRequest] = useState(false);
  const workspaces = workspacesKey(mission);
  const pullRequests = useMissionPullRequests(mission);
  const request = forgeCopy(
    missionForge(mission, project?.repositories ?? [], pullRequests.pullRequests),
  ).Request;

  useEffect(() => {
    if (workspaces) usePullRequestStore.getState().load(mission.id, workspaces, 0);
  }, [mission.id, workspaces]);

  const archived = mission.archivedAt !== null;

  if (pullRequest && !archived)
    return (
      <PullRequestDetailView request={request} onBack={() => setPullRequest(false)}>
        <MissionPullRequestPage
          mission={mission}
          project={project}
          prompt={threadId ? prompt : undefined}
          onPromptSent={onPromptSent}
        />
      </PullRequestDetailView>
    );

  return (
    <>
      <MissionChanges
        mission={mission}
        project={project}
        sessions={sessions.filter((session) => session.kind === "diff")}
        selected={repositoryId}
        revision={revision}
        onSelect={setRepositoryId}
        onShowPullRequest={() => setPullRequest(true)}
      >
        {mission.workspaces.length > 0 && !archived && (
          <PullRequestCardsView>
            <MissionPullRequests
              mission={mission}
              project={project}
              prompt={threadId ? prompt : undefined}
              onDetails={() => setPullRequest(true)}
            />
          </PullRequestCardsView>
        )}
      </MissionChanges>
      {mission.workspaces.length > 0 && mission.harnessId && (
        <PullRequestWatchBarView>
          <MissionPullRequestWatch mission={mission} project={project} />
        </PullRequestWatchBarView>
      )}
    </>
  );
}

function MissionTerminals({
  mission,
  project,
  sessions,
  toggled,
  onAddToMessage,
  onClose,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
  toggled: boolean;
  onAddToMessage(block: string): void;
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
    <TerminalPanelView
      focused={toggled}
      onClose={onClose}
      workspaces={
        mission.workspaces.length > 1 && (
          <TerminalWorkspaceSelectView
            value={repositoryId ?? null}
            repositoryIds={mission.workspaces.map((workspace) => workspace.repositoryId)}
            nameOf={repositoryName}
            onChoose={setChosen}
          />
        )
      }
    >
      {!repositoryId ? (
        <NoTerminalView prepared={mission.workspaces.length > 0} />
      ) : (
        <MissionTerminal
          key={repositoryId}
          session={session}
          opening={opening}
          error={error}
          addUnavailable={
            mission.archivedAt !== null
              ? "This mission is archived. Unarchive it to write a message."
              : mission.harnessId
                ? undefined
                : "This mission has no conversation."
          }
          onAdd={onAddToMessage}
          onOpen={() => void open()}
        />
      )}
    </TerminalPanelView>
  );
}
