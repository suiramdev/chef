import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { type Delegation, type ThreadProjection } from "@chef/client-runtime/thread-projection";
import type { Bot, Mission, Project, Session, TerminalSession } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Item, ItemGroup } from "@chef/ui/components/item";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconBack } from "@pixilui/icons/react/back";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";

import { missionStatus, MissionStatusIcon } from "../../../entities/mission";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import {
  type AddedMissionTab,
  PluginPart,
  PluginServerNotice,
  usePluginHost,
} from "../../../shared/plugins";
import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import { DelegatedRunSteps, WorkStatus } from "../../../widgets/chat-transcript";
import type { FileExplorer } from "../model/file-explorer";
import { useMissionPrompt } from "../model/use-mission-prompt";
import { missionForge, useMissionPullRequests } from "../model/use-mission-pull-requests";
import { MissionChanges } from "./MissionChanges";
import { MissionFiles } from "./MissionFiles";
import { MissionPullRequestPage } from "./MissionPullRequestPage";
import { MissionPullRequests } from "./MissionPullRequests";
import { MissionPullRequestWatch } from "./MissionPullRequestWatch";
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
  onPromptSent,
}: {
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
    <aside
      id={id}
      aria-label="Mission sidebar"
      className="absolute inset-y-0 right-0 z-10 flex w-2/5 max-w-xl min-w-80 shrink-0 flex-col border-l bg-background @2xl:static"
    >
      <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
        <ResizablePanel id="views" minSize="20%" className="flex min-h-0 flex-col">
          <Tabs
            value={shown}
            onValueChange={(value: string) => onTabChange(value)}
            className="min-h-0 min-w-0 flex-1"
          >
            <div className="-mb-2 flex min-h-11 shrink-0 items-center overflow-x-auto border-b px-2">
              <TabsList size="compact" aria-label="Mission views">
                {tabs.map((item) => (
                  <CountedTab key={item.id} value={item.id} title={item.title} count={item.count} />
                ))}
              </TabsList>
            </div>
            {tabs.map((item) => (
              <TabsContent key={item.id} value={item.id} className="flex min-h-0 min-w-0 flex-col">
                {item.content}
              </TabsContent>
            ))}
          </Tabs>
        </ResizablePanel>
        {terminalOpen && (
          <>
            <ResizableHandle aria-label="Resize terminal" />
            <ResizablePanel
              id="terminal"
              defaultSize="45%"
              minSize="20%"
              className="flex min-h-0 flex-col"
            >
              <MissionTerminals
                mission={mission}
                project={project}
                sessions={sessions}
                toggled={toggled}
                onClose={() => toggleTerminal(false)}
              />
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      {!archived && !terminalOpen && (
        <div className="flex h-10 shrink-0 items-center border-t px-2">
          <TerminalToggle open={false} focused={toggled} onOpenChange={toggleTerminal} />
        </div>
      )}
    </aside>
  );
}

function PluginMissionTab({ tab, mission }: { tab: AddedMissionTab; mission: Mission }) {
  const Content = tab.component;

  return (
    <>
      <PluginServerNotice plugin={tab.plugin} />
      <PluginPart
        onFailure={tab.onFailure}
        fallback={
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{tab.title} stopped working</EmptyTitle>
              <EmptyDescription>
                The rest of the mission still works. The error is on {tab.pluginName}’s row in
                Marketplace › Plug-ins.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
      >
        <ScrollArea className="min-h-0 flex-1">
          <Content mission={mission} />
        </ScrollArea>
      </PluginPart>
    </>
  );
}

function CountedTab({
  value,
  title,
  count,
}: {
  value: string;
  title: string;
  count: number | undefined;
}) {
  return (
    <TabsTrigger value={value} aria-label={count ? `${title}, ${count}` : title}>
      {title}
      {count ? <span className="text-xs text-muted-foreground tabular-nums">{count}</span> : null}
    </TabsTrigger>
  );
}

function TerminalToggle({
  open,
  focused,
  onOpenChange,
}: {
  open: boolean;
  focused: boolean;
  onOpenChange(open: boolean): void;
}) {
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focused) button.current?.focus();
  }, [focused]);

  return (
    <Button
      ref={button}
      type="button"
      variant="ghost"
      size="sm"
      aria-expanded={open}
      onClick={() => onOpenChange(!open)}
    >
      <IconTerminal aria-hidden="true" />
      Terminal
      <IconDisclosure aria-hidden="true" className="rotate-180" />
    </Button>
  );
}

function DetailHeader({
  back,
  onBack,
  children,
}: {
  back: string;
  onBack(): void;
  children: ReactNode;
}) {
  return (
    <header className="flex min-h-10 min-w-0 shrink-0 items-center gap-2 border-b px-2">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Back to ${back}`}
        onClick={onBack}
      >
        <IconBack aria-hidden="true" />
      </Button>
      {children}
    </header>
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
  activity,
  selected,
  bots,
  onSelect,
}: {
  activity: ActivityState;
  selected: string | null;
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>;
  onSelect(id: string | null): void;
}) {
  const { view } = useDesktopState();
  const opened = activity.delegations.find((delegation) => delegation.id === selected);

  if (opened) {
    return (
      <section
        aria-label={opened.subagent ? "Sub-agent" : "Delegated mission"}
        className="flex min-h-0 flex-1 flex-col"
      >
        <DetailHeader back="Activity" onBack={() => onSelect(null)}>
          <IconAgentTeam aria-hidden="true" className="size-5 shrink-0" />
          <h2 className="min-w-0 truncate text-sm font-medium" title={opened.mission}>
            {opened.mission}
          </h2>
          <WorkStatus status={opened.status} />
        </DetailHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-3">
            <DelegatedRunSteps delegation={opened} />
          </div>
        </ScrollArea>
      </section>
    );
  }

  const count = activity.delegations.length + activity.startedMissions.length;

  const running = (missionId: string) =>
    view.status === "ready" &&
    view.snapshot.activity.some((entry) => entry.missionId === missionId);

  return (
    <>
      {count === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing handed off yet</EmptyTitle>
            <EmptyDescription>
              The missions this one starts and the work its agents delegate show up here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-5 p-3">
            {activity.startedMissions.length > 0 && (
              <ActivitySection
                title="Started missions"
                count={activity.startedMissions.length}
                Icon={IconGitFork}
              >
                {activity.startedMissions.map((started) => {
                  const status = missionStatus(running(started.id));

                  return (
                    <div key={started.id} role="listitem">
                      <Item
                        size="sm"
                        render={
                          <Link to="/missions/$missionId" params={{ missionId: started.id }} />
                        }
                      >
                        {started.ownerBotId === null ? (
                          <IconProgress aria-hidden="true" className="size-4 shrink-0" />
                        ) : (
                          <AgentAvatar
                            avatar={botAvatarById(bots, started.ownerBotId)}
                            className="size-4 shrink-0"
                          />
                        )}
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
                      </Item>
                    </div>
                  );
                })}
              </ActivitySection>
            )}
            {[
              { subagent: true, title: "Sub-agents", noun: "Sub-agent" },
              { subagent: false, title: "Delegated missions", noun: "Delegated mission" },
            ].map(({ subagent, title, noun }) => {
              const listed = activity.delegations.filter(
                (delegation) => delegation.subagent === subagent,
              );

              return listed.length > 0 ? (
                <ActivitySection
                  key={title}
                  title={title}
                  count={listed.length}
                  Icon={IconAgentTeam}
                >
                  {listed.map((delegation) => (
                    <div key={delegation.id} role="listitem">
                      <Item
                        size="sm"
                        className="text-start"
                        render={<button type="button" onClick={() => onSelect(delegation.id)} />}
                      >
                        <IconAgentTeam aria-hidden="true" className="size-5 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{noun}</span>
                          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="min-w-0 truncate">“{delegation.mission}”</span>
                            <WorkStatus status={delegation.status} />
                          </span>
                        </span>
                        <IconForward
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </Item>
                    </div>
                  ))}
                </ActivitySection>
              ) : null;
            })}
          </div>
        </ScrollArea>
      )}
    </>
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
      <ItemGroup>{children}</ItemGroup>
    </section>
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
      <section aria-label={request} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DetailHeader back="Changes" onBack={() => setPullRequest(false)}>
          <h2 className="text-sm font-medium">{request}</h2>
        </DetailHeader>
        <MissionPullRequestPage
          mission={mission}
          project={project}
          prompt={threadId ? prompt : undefined}
          onPromptSent={onPromptSent}
        />
      </section>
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
          <div className="shrink-0 px-3 pt-3 empty:hidden">
            <MissionPullRequests
              mission={mission}
              project={project}
              prompt={threadId ? prompt : undefined}
              onDetails={() => setPullRequest(true)}
            />
          </div>
        )}
      </MissionChanges>
      {mission.workspaces.length > 0 && mission.harnessId && (
        <div className="shrink-0 border-t px-2 py-1.5">
          <MissionPullRequestWatch mission={mission} project={project} />
        </div>
      )}
    </>
  );
}

function MissionTerminals({
  mission,
  project,
  sessions,
  toggled,
  onClose,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<Session>;
  toggled: boolean;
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
    <section aria-label="Terminal panel" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 px-2">
        <TerminalToggle open focused={toggled} onOpenChange={onClose} />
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
      </header>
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
    </section>
  );
}
