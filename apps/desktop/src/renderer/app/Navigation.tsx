import {
  activityPeriod,
  activityPeriods,
  type ActivityPeriod,
} from "@chef/client-runtime/relative-time";
import {
  isThreadUnread,
  missionActivityStatuses,
  type Bot,
  type Project,
  type Mission,
  type MissionActivity,
  type PullRequest,
  botAvatar,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { createSheetHandle } from "@chef/ui/components/sheet";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { Speck } from "@chef/ui/components/speck";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { IconFolderAdd } from "@pixilui/icons/react/folder-add";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconMore } from "@pixilui/icons/react/more";
import { IconNote } from "@pixilui/icons/react/note";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconSettings } from "@pixilui/icons/react/settings";
import { IconSort } from "@pixilui/icons/react/sort";
import { IconStore } from "@pixilui/icons/react/store";
import { Link, useLocation } from "@tanstack/react-router";
import {
  type ComponentType,
  Fragment,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";

import chefLogo from "../../../assets/chef.svg";
import { missionStatus, MissionStatusIcon, type MissionStatus } from "../entities/mission";
import { ProjectIcon } from "../entities/project";
import { RepositoryIcon } from "../entities/repository";
import { DeleteAgentDialog } from "../features/manage-agent";
import { ProjectDrawer } from "../features/manage-project";
import {
  MarketplaceNavigation,
  useMarketplaceData,
  useMarketplaceUpdates,
} from "../pages/marketplace";
import { observeWorkspaceRefreshes } from "../pages/mission";
import { SettingsNavigation } from "../pages/settings";
import { type DesktopView, type ServerView, useDesktopState } from "../shared/api";
import { useMinuteClock } from "../shared/lib/relative-time";
import { usePullRequestStore, workspacesKey, type MissionPullRequestsLoad } from "../shared/model";
import { type AddedPage, PluginPartIcon, usePluginHost } from "../shared/plugins";
import { AgentAvatarBadge, type AgentMood } from "../shared/ui/agent-avatar";
import { addAgent } from "../widgets/agent-form";
import { ArchivedMissions } from "./ArchivedMissions";
import { MissionNavigationItem } from "./MissionNavigationItem";
import { InServer, listedServers } from "./ServerScope";
import { useSidebarSelection } from "./sidebar-selection";
import { SelectionMenuItems, SidebarSelection } from "./SidebarSelection";

function MissionTree({
  missions,
  activity,
  pathname,
  projectLabel,
}: {
  missions: ReadonlyArray<Mission>;
  activity: ReadonlyMap<string, MissionActivity["status"]>;
  pathname: string;
  projectLabel?: (mission: Mission) => string | undefined;
}) {
  const listed = new Set(missions.map((mission) => mission.id));
  const nested = (mission: Mission) =>
    mission.parentMissionId !== null && listed.has(mission.parentMissionId);

  const children = Map.groupBy(missions.filter(nested), (mission) => mission.parentMissionId);

  const entry = (mission: Mission): ReactNode => {
    const started = children.get(mission.id);

    return (
      <Fragment key={mission.id}>
        <InServer id={mission.id}>
          <MissionNavigationItem
            mission={mission}
            activity={activity.get(mission.id)}
            current={pathname === `/missions/${mission.id}`}
            projectLabel={projectLabel?.(mission)}
          />
        </InServer>
        {started && (
          <li>
            <SidebarMenuSub
              className="mr-0 ml-2.5"
              aria-label={`Missions started by ${mission.name}`}
            >
              {started.map(entry)}
            </SidebarMenuSub>
          </li>
        )}
      </Fragment>
    );
  };

  return missions.filter((mission) => !nested(mission)).map(entry);
}

type ProjectMenuAction = {
  label: string;
  Icon: typeof IconEqualizer;
  link: ReactElement;
};

function ProjectMenuItems({
  actions,
  Item,
}: {
  actions: ReadonlyArray<ProjectMenuAction>;
  Item: ComponentType<{ render?: ReactElement; children?: ReactNode }>;
}) {
  return actions.map(({ label, Icon, link }) => (
    <Item key={label} render={link}>
      <Icon aria-hidden="true" />
      {label}
    </Item>
  ));
}

// SAFETY: project null is the group of Missions outside any Project; it has no settings, only a way to start another such Mission.
function ProjectEntry({
  project,
  server,
  missions,
  activity,
  open,
  onOpenChange,
}: {
  project: Project | null;
  server?: ServerView["info"];
  missions: ReadonlyArray<Mission>;
  activity: ReadonlyMap<string, MissionActivity["status"]>;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { state, isMobile, setOpen: setSidebarOpen, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const name = project?.name ?? noProjectLabel;
  const selectionKey = project && !server ? (`project:${project.id}` as const) : undefined;

  const { selected, bulk } = useSidebarSelection(selectionKey);

  const newMission: ProjectMenuAction = {
    label: project ? "New mission" : "New mission without a project",
    Icon: IconAdd,
    link: (
      <Link
        to="/"
        search={{ projectId: project?.id ?? null }}
        state={() => ({ newMissionDraft: crypto.randomUUID() })}
        onClick={() => setOpenMobile(false)}
      />
    ),
  };

  const moreActions: ReadonlyArray<ProjectMenuAction> =
    project && !server
      ? [
          {
            label: "Project settings",
            Icon: IconEqualizer,
            link: (
              <Link
                to="/settings/projects/$projectId"
                params={{ projectId: project.id }}
                onClick={() => setOpenMobile(false)}
              />
            ),
          },
        ]
      : [];

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        if (state === "collapsed" && !isMobile) {
          setSidebarOpen(true);
          onOpenChange(true);
        } else onOpenChange(next);
      }}
      render={<SidebarMenuItem />}
    >
      <div
        className="group/project-row relative"
        data-menu-open={dropdownOpen || contextMenuOpen ? "" : undefined}
      >
        <ContextMenu onOpenChange={setContextMenuOpen}>
          <SidebarMenuButton
            size="sm"
            tooltip={server ? `${name} on ${server.name}` : name}
            aria-label={server ? `${name} on ${server.name}` : undefined}
            aria-description={selected ? "Selected" : undefined}
            data-selection-key={selectionKey}
            isSelected={selected}
            render={<ContextMenuTrigger render={<CollapsibleTrigger />} />}
          >
            {project ? (
              <ProjectIcon project={project}>
                <RepositoryIcon
                  repository={
                    project.repositories.length === 1 ? project.repositories[0] : undefined
                  }
                />
              </ProjectIcon>
            ) : (
              <IconProgress aria-hidden="true" />
            )}
            <span className="min-w-0 truncate">{name}</span>
            {server && (
              <span className="min-w-0 shrink truncate text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
                {server.name}
              </span>
            )}
            <span
              aria-hidden="true"
              className="hidden text-sidebar-foreground/60 tabular-nums group-data-panel-open/menu-button:inline group-data-[collapsible=icon]:hidden!"
            >
              {missions.length}
            </span>
            {!server && (
              <span
                aria-hidden="true"
                className="hidden w-12 shrink-0 group-focus-within/project-row:block group-hover/project-row:block group-data-menu-open/project-row:block group-data-[collapsible=icon]:hidden!"
              />
            )}
            <IconForward
              aria-hidden="true"
              className="ml-auto size-2! text-sidebar-foreground group-data-[collapsible=icon]:hidden"
            />
          </SidebarMenuButton>
          {!server && (
            <ContextMenuContent>
              {bulk ? (
                <SelectionMenuItems />
              ) : (
                <ProjectMenuItems actions={[newMission, ...moreActions]} Item={ContextMenuItem} />
              )}
            </ContextMenuContent>
          )}
        </ContextMenu>
        {!server && (
          <div className="absolute top-0.5 right-5 hidden items-center gap-0.5 group-focus-within/project-row:flex group-hover/project-row:flex group-data-menu-open/project-row:flex group-data-[collapsible=icon]:hidden!">
            {moreActions.length > 0 && (
              <DropdownMenu onOpenChange={setDropdownOpen}>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`More actions for ${name}`}
                          />
                        }
                      />
                    }
                  >
                    <IconMore aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent>More actions</TooltipContent>
                </Tooltip>
                <DropdownMenuContent className="w-44">
                  <ProjectMenuItems actions={moreActions} Item={DropdownMenuItem} />
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={project ? `New mission in ${project.name}` : newMission.label}
                    render={newMission.link}
                  />
                }
              >
                <IconAdd aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>{newMission.label}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
      <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
        {missions.length === 0 ? (
          <p className="py-1 pr-2 pl-2 text-xs text-sidebar-foreground/60">No missions yet</p>
        ) : (
          <SidebarMenu className="mt-1">
            <MissionTree missions={missions} activity={activity} pathname={pathname} />
          </SidebarMenu>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

type AgentChatState = "working" | "waiting" | "unread";

const agentChatStateLabels: Record<AgentChatState, string> = {
  working: "Working",
  waiting: "Waiting for you",
  unread: "Unread replies",
};

function agentMood(view: DesktopView, agentId: string): AgentMood {
  const status =
    view.status === "ready"
      ? view.snapshot.chatActivity.find((entry) => entry.botId === agentId)?.status
      : undefined;

  if (status === "preparing") return "thinking";
  if (status === "running") return "working";
  if (status === "awaiting-approval") return "waiting";

  return agentChatState(view, agentId) === "unread" ? "news" : "idle";
}

function agentChatState(view: DesktopView, agentId: string): AgentChatState | undefined {
  if (view.status !== "ready") return undefined;
  const activity = view.snapshot.chatActivity.find((entry) => entry.botId === agentId);

  if (activity?.status === "awaiting-approval") return "waiting";
  if (activity) return "working";
  const chat = view.snapshot.threads.find(
    (thread) => thread.botId === agentId && thread.missionId === null,
  );

  return chat && isThreadUnread(chat) ? "unread" : undefined;
}

function AgentEntry({
  agent,
  mood,
  state,
  onDelete,
}: {
  agent: Bot;
  mood: AgentMood;
  state: AgentChatState | undefined;
  onDelete(): void;
}) {
  const { setOpenMobile } = useSidebar();
  const descriptionId = useId();
  const pathname = useLocation({ select: (location) => location.pathname });
  const current = pathname === `/agents/${agent.id}`;
  const shown = state === "unread" && current ? undefined : state;
  const { selected, bulk } = useSidebarSelection(`agent:${agent.id}`);
  const description = [shown && agentChatStateLabels[shown], selected && "Selected"]
    .filter(Boolean)
    .join(" · ");

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const edit = (
    <Link
      to="/settings/agents/$agentId"
      params={{ agentId: agent.id }}
      onClick={() => setOpenMobile(false)}
    />
  );

  const actions = [
    {
      label: "Edit agent",
      Icon: IconEqualizer,
      link: edit,
      run: undefined,
      destructive: false,
    },
    {
      label: "Delete agent",
      Icon: IconDelete,
      link: undefined,
      run: onDelete,
      destructive: true,
    },
  ];

  return (
    <SidebarMenuItem>
      <div
        className="group/agent-row relative"
        data-menu-open={dropdownOpen || contextMenuOpen ? "" : undefined}
      >
        <ContextMenu onOpenChange={setContextMenuOpen}>
          <SidebarMenuButton
            size="lg"
            tooltip={[agent.name, agent.title, shown && agentChatStateLabels[shown]]
              .filter(Boolean)
              .join(" · ")}
            isActive={current}
            isSelected={selected}
            render={
              <ContextMenuTrigger
                render={
                  <Link
                    to="/agents/$agentId"
                    params={{ agentId: agent.id }}
                    aria-label={`${agent.name}, ${agent.title}`}
                    data-selection-key={`agent:${agent.id}`}
                    aria-describedby={description ? descriptionId : undefined}
                    onClick={() => setOpenMobile(false)}
                  />
                }
              />
            }
          >
            <AgentAvatarBadge
              avatar={botAvatar(agent)}
              mood={mood}
              className="size-8 group-data-[collapsible=icon]:ml-1 group-data-[collapsible=icon]:size-6 [&>svg]:size-full!"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span
                className={`truncate text-sidebar-foreground ${shown && shown !== "working" ? "font-semibold" : ""}`}
              >
                {agent.name}
              </span>
              <span className="truncate text-xs text-muted-foreground">{agent.title}</span>
            </span>
            {shown && (
              <span
                aria-hidden="true"
                className="flex size-4 shrink-0 items-center justify-center group-focus-within/agent-row:invisible group-hover/agent-row:invisible group-data-menu-open/agent-row:invisible"
              >
                {shown === "working" ? (
                  <MissionStatusIcon status="In progress" />
                ) : (
                  <Speck state={shown === "waiting" ? "attention" : "unread"} />
                )}
              </span>
            )}
          </SidebarMenuButton>
          <ContextMenuContent>
            {bulk ? (
              <SelectionMenuItems />
            ) : (
              actions.map(({ label, Icon, link, run, destructive }) => (
                <Fragment key={label}>
                  {destructive && <ContextMenuSeparator />}
                  <ContextMenuItem
                    variant={destructive ? "destructive" : "default"}
                    render={link}
                    onClick={run}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </ContextMenuItem>
                </Fragment>
              ))
            )}
          </ContextMenuContent>
        </ContextMenu>
        {description && (
          <span id={descriptionId} hidden>
            {description}
          </span>
        )}
        <div className="absolute top-3 right-2 hidden items-center group-focus-within/agent-row:flex group-hover/agent-row:flex group-data-menu-open/agent-row:flex group-data-[collapsible=icon]:hidden!">
          <DropdownMenu onOpenChange={setDropdownOpen}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`More actions for ${agent.name}`}
                      />
                    }
                  />
                }
              >
                <IconMore aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>More actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent className="w-44">
              {actions.map(({ label, Icon, link, run, destructive }) => (
                <Fragment key={label}>
                  {destructive && <DropdownMenuSeparator />}
                  <DropdownMenuItem
                    variant={destructive ? "destructive" : "default"}
                    render={link}
                    onClick={run}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </DropdownMenuItem>
                </Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </SidebarMenuItem>
  );
}

// SAFETY: the Agents header toggles the section; collapsed, it renders no agent at all.
function AgentsGroup({ view }: { view: DesktopView }) {
  const { setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Bot | null>(null);
  const agents =
    view.status === "ready" ? view.snapshot.bots.filter((bot) => bot.archivedAt === null) : [];

  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<SidebarGroup />}>
      <div className="relative group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel
          className="group/agents-trigger h-7 w-full"
          render={<CollapsibleTrigger />}
        >
          Agents
          <IconForward aria-hidden="true" className="ml-auto size-2! text-sidebar-foreground" />
        </SidebarGroupLabel>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="absolute top-0.5 right-5"
                aria-label="Add agent"
                disabled={view.status !== "ready"}
                onClick={() => {
                  setOpenMobile(false);
                  addAgent();
                }}
              />
            }
          >
            <IconAdd aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Add agent</TooltipContent>
        </Tooltip>
      </div>
      <CollapsibleContent render={<SidebarGroupContent />}>
        {view.status === "ready" && agents.length === 0 ? (
          <p className="py-1 pr-2 pl-2 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
            No agents yet.
          </p>
        ) : (
          <SidebarMenu>
            {agents.map((agent) => (
              <AgentEntry
                key={agent.id}
                agent={agent}
                mood={agentMood(view, agent.id)}
                state={agentChatState(view, agent.id)}
                onDelete={() => setDeleting(agent)}
              />
            ))}
          </SidebarMenu>
        )}
      </CollapsibleContent>
      {deleting && (
        <DeleteAgentDialog
          agent={deleting}
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
        />
      )}
    </Collapsible>
  );
}

function NewMission({ disabled }: { disabled: boolean }) {
  const { setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });

  return (
    <SidebarMenuButton
      size="sm"
      tooltip="New mission"
      isActive={pathname === "/"}
      disabled={disabled}
      render={
        <Link
          to="/"
          search={{}}
          state={() => ({ newMissionDraft: crypto.randomUUID() })}
          onClick={() => setOpenMobile(false)}
        />
      }
    >
      <IconEdit aria-hidden="true" />
      <span>New mission</span>
    </SidebarMenuButton>
  );
}

const noProjectLabel = "No project";

// SAFETY: Missions outside any Project share one sidebar group; its key can't collide with a Project id, which is a UUID.
const noProjectGroup = "no-project";

const missionSorts = ["project", "activity", "mission-status", "pull-request-status"] as const;

type MissionSort = (typeof missionSorts)[number];

const missionSortLabels: Record<MissionSort, string> = {
  project: "Project",
  activity: "Activity",
  "mission-status": "Mission status",
  "pull-request-status": "Pull request status",
};

const missionSortKey = "chef.mission-sort";

const missionStatusSections = ["Waiting for approval", "In progress", "Completed"] as const;

type MissionStatusSection = MissionStatus | "Waiting for approval";

const missionStatusSection = (
  activity: MissionActivity["status"] | undefined,
): MissionStatusSection =>
  activity === "awaiting-approval" ? "Waiting for approval" : missionStatus(activity !== undefined);

const pullRequestSections = ["Open", "Draft", "Merged", "Closed", "No pull request"] as const;

type PullRequestSection = (typeof pullRequestSections)[number];

const pullRequestSectionOf: Record<PullRequest["state"], PullRequestSection> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
};

// SAFETY: a Mission is filed under the state of its first found change request, the same one its sidebar icon shows; until its workspaces have loaded, it has none.
function pullRequestSection(
  mission: Mission,
  load: MissionPullRequestsLoad | undefined,
): PullRequestSection {
  const found =
    load?.workspaces === workspacesKey(mission)
      ? load.pullRequests?.find((entry) => entry.result.status === "found")?.result
      : undefined;

  return found?.status === "found"
    ? pullRequestSectionOf[found.pullRequest.state]
    : "No pull request";
}

function MissionSectionEntry({
  label,
  missions,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  missions: number;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      render={<SidebarMenuItem className="group-data-[collapsible=icon]:hidden" />}
    >
      <SidebarMenuButton size="sm" render={<CollapsibleTrigger />}>
        <span className="min-w-0 truncate">{label}</span>
        <span aria-hidden="true" className="text-sidebar-foreground/60 tabular-nums">
          {missions}
        </span>
        <IconForward aria-hidden="true" className="ml-auto size-2! text-sidebar-foreground" />
      </SidebarMenuButton>
      <CollapsibleContent>
        <SidebarMenu className="mt-1">{children}</SidebarMenu>
      </CollapsibleContent>
    </Collapsible>
  );
}

function readMissionSort(): MissionSort {
  const stored = localStorage.getItem(missionSortKey);

  if (stored === "status") return "pull-request-status";

  return missionSorts.find((sort) => sort === stored) ?? "project";
}

function MissionsSection({
  view,
  activity,
  openGroups,
  onGroupOpenChange,
}: {
  view: DesktopView;
  activity: ReadonlyMap<string, MissionActivity["status"]>;
  openGroups: ReadonlySet<string>;
  onGroupOpenChange(group: string, open: boolean): void;
}) {
  const { setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [sort, setSort] = useState<MissionSort>(readMissionSort);
  const [addProject] = useState(createSheetHandle);
  const { servers } = useDesktopState();
  const remote = listedServers(servers);
  const localProjects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const remoteProjects = remote.flatMap((server) =>
    (server.snapshot?.projects ?? []).flatMap((project) =>
      project.archivedAt === null ? [{ project, server: server.info }] : [],
    ),
  );

  const projects = [...localProjects, ...remoteProjects.map(({ project }) => project)];
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const missions = [
    ...(view.status === "ready" ? view.snapshot.missions : []),
    ...remote.flatMap((server) => server.snapshot?.missions ?? []),
  ].filter(
    (mission) =>
      mission.archivedAt === null &&
      (mission.projectId === null || projectNames.has(mission.projectId)),
  );

  const withoutProject = missions.filter((mission) => mission.projectId === null);
  const now = useMinuteClock();
  const pullRequests = usePullRequestStore((store) => store.missions);
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<string>>(() => new Set());

  const sectionOf = (
    mission: Mission,
  ): ActivityPeriod | MissionStatusSection | PullRequestSection => {
    if (sort === "mission-status") return missionStatusSection(activity.get(mission.id));
    if (sort === "pull-request-status")
      return pullRequestSection(mission, pullRequests[mission.id]);

    return activityPeriod(mission.lastActivityAt, now);
  };

  const sectionOrder: ReadonlyArray<string> =
    sort === "mission-status"
      ? missionStatusSections
      : sort === "pull-request-status"
        ? pullRequestSections
        : activityPeriods;

  const bySection = Map.groupBy<string, Mission>(
    missions.toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt)),
    sectionOf,
  );

  const activeMission = missions.find((mission) => pathname === `/missions/${mission.id}`);
  const activeSection = activeMission && `${sort}:${sectionOf(activeMission)}`;

  useEffect(() => {
    if (!activeSection) return;
    setCollapsedSections((current) => {
      if (!current.has(activeSection)) return current;
      const next = new Set(current);

      next.delete(activeSection);

      return next;
    });
  }, [activeSection, pathname]);

  // SAFETY: rows load their change requests when they render, but a collapsed section renders none, so sorting by pull request status asks for every Mission up front; load ignores fresh or in-flight requests.
  const pullRequestLoads =
    sort === "pull-request-status"
      ? missions.map((mission) => `${mission.id}=${workspacesKey(mission)}`).join(";")
      : "";

  useEffect(() => {
    for (const entry of pullRequestLoads ? pullRequestLoads.split(";") : []) {
      const [missionId = "", workspaces = ""] = entry.split("=");

      if (workspaces) usePullRequestStore.getState().load(missionId, workspaces);
    }
  }, [pullRequestLoads]);

  function setSectionOpen(key: string, open: boolean) {
    setCollapsedSections((current) => {
      const next = new Set(current);

      if (open) next.delete(key);
      else next.add(key);

      return next;
    });
  }

  function changeSort(next: MissionSort) {
    localStorage.setItem(missionSortKey, next);
    setSort(next);
  }

  return (
    <SidebarGroup>
      <div className="flex items-center justify-between pr-1 group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel className="h-7">Missions</SidebarGroupLabel>
        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="More actions for Missions"
                      />
                    }
                  />
                }
              >
                <IconMore aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>More actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                disabled={view.status !== "ready"}
                render={
                  <Link
                    to="/"
                    search={{}}
                    state={() => ({ newMissionDraft: crypto.randomUUID() })}
                    onClick={() => setOpenMobile(false)}
                  />
                }
              >
                <IconAdd aria-hidden="true" />
                New mission
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={view.status !== "ready"}
                onClick={() => addProject.open(null)}
              >
                <IconFolderAdd aria-hidden="true" />
                Add a project
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <IconSort aria-hidden="true" />
                  Sort by
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-48">
                  <DropdownMenuRadioGroup
                    value={sort}
                    onValueChange={(next: MissionSort) => changeSort(next)}
                  >
                    {missionSorts.map((option) => (
                      <DropdownMenuRadioItem key={option} value={option} closeOnClick>
                        {missionSortLabels[option]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <ProjectDrawer
              handle={addProject}
              trigger={
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Add project"
                      disabled={view.status !== "ready"}
                    />
                  }
                >
                  <IconFolderAdd aria-hidden="true" />
                </TooltipTrigger>
              }
            />
            <TooltipContent>Add project</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <SidebarGroupContent>
        {view.status === "ready" && missions.length === 0 && projects.length === 0 ? (
          <p className="px-2 py-1 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
            No missions yet
          </p>
        ) : sort !== "project" ? (
          missions.length === 0 ? (
            <p className="px-2 py-1 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
              No missions yet
            </p>
          ) : (
            <SidebarMenu aria-label={`Missions by ${missionSortLabels[sort].toLowerCase()}`}>
              {sectionOrder.flatMap((section) => {
                const entries = bySection.get(section);
                const key = `${sort}:${section}`;

                return entries
                  ? [
                      <MissionSectionEntry
                        key={key}
                        label={section}
                        missions={entries.length}
                        open={!collapsedSections.has(key)}
                        onOpenChange={(open) => setSectionOpen(key, open)}
                      >
                        <MissionTree
                          missions={entries}
                          activity={activity}
                          pathname={pathname}
                          projectLabel={(mission) =>
                            mission.projectId === null
                              ? noProjectLabel
                              : projectNames.get(mission.projectId)
                          }
                        />
                      </MissionSectionEntry>,
                    ]
                  : [];
              })}
            </SidebarMenu>
          )
        ) : (
          <SidebarMenu aria-label="Missions by project">
            {withoutProject.length > 0 && (
              <ProjectEntry
                project={null}
                missions={withoutProject}
                activity={activity}
                open={openGroups.has(noProjectGroup)}
                onOpenChange={(open) => onGroupOpenChange(noProjectGroup, open)}
              />
            )}
            {[
              ...localProjects.map((project) => ({ project, server: undefined })),
              ...remoteProjects,
            ].map(({ project, server }) => (
              <ProjectEntry
                key={project.id}
                project={project}
                server={server}
                missions={missions.filter((mission) => mission.projectId === project.id)}
                activity={activity}
                open={openGroups.has(project.id)}
                onOpenChange={(open) => onGroupOpenChange(project.id, open)}
              />
            ))}
          </SidebarMenu>
        )}
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function ChefHeader() {
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarHeader data-title-bar className="h-10 justify-center mac:h-18 mac:justify-end">
      <Link
        to="/"
        aria-label="Chef home"
        onClick={() => setOpenMobile(false)}
        className="flex h-6 items-center gap-2 rounded-md px-1 text-base font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-ring"
      >
        <img src={chefLogo} alt="" className="size-6 shrink-0 dark:invert" />
        <span className="group-data-[collapsible=icon]:hidden">chef.</span>
      </Link>
    </SidebarHeader>
  );
}

const atPage = ({ path }: AddedPage, pathname: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

// SAFETY: the pages used less often sit under More, which expands in place in the sidebar rather than in a popover.
function MoreNavigation({ pages }: { pages: ReadonlyArray<AddedPage> }) {
  const { state, isMobile, setOpen: setSidebarOpen, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [open, setOpen] = useState(() => pages.some((page) => atPage(page, pathname)));

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        if (state === "collapsed" && !isMobile) {
          setSidebarOpen(true);
          setOpen(true);
        } else setOpen(next);
      }}
      render={<SidebarMenuItem />}
    >
      <SidebarMenuButton size="sm" tooltip="More" render={<CollapsibleTrigger />}>
        <IconMore aria-hidden="true" />
        <span>More</span>
        <IconForward
          aria-hidden="true"
          className="ml-auto size-2! text-sidebar-foreground group-data-[collapsible=icon]:hidden"
        />
      </SidebarMenuButton>
      <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
        <SidebarMenuSub>
          {pages.map((page) => (
            <SidebarMenuSubItem key={page.key}>
              <SidebarMenuSubButton
                size="sm"
                isActive={atPage(page, pathname)}
                render={<Link to={page.path} onClick={() => setOpenMobile(false)} />}
              >
                <PluginPartIcon part={page} />
                <span>{page.title}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
          <SidebarMenuSubItem>
            <SidebarMenuSubButton
              size="sm"
              render={<Link to="/settings/general" onClick={() => setOpenMobile(false)} />}
            >
              <IconSettings aria-hidden="true" />
              <span>Settings</span>
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

function PluginPageLink({ page, pathname }: { page: AddedPage; pathname: string }) {
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        tooltip={page.title}
        isActive={atPage(page, pathname)}
        render={<Link to={page.path} onClick={() => setOpenMobile(false)} />}
      >
        <PluginPartIcon part={page} />
        <span>{page.title}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function MainNavigation({
  view,
  openProjects,
  onProjectOpenChange,
}: {
  view: DesktopView;
  openProjects: ReadonlySet<string>;
  onProjectOpenChange(projectId: string, open: boolean): void;
}) {
  const { setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const updates = useMarketplaceUpdates();
  const { pages } = usePluginHost((state) => state.additions);
  const { servers } = useDesktopState();
  const activity = missionActivityStatuses([
    ...(view.status === "ready" ? view.snapshot.activity : []),
    ...listedServers(servers).flatMap((server) => server.snapshot?.activity ?? []),
  ]);

  return (
    <SidebarContent>
      <nav aria-label="Main">
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <NewMission disabled={view.status !== "ready"} />
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Contributions"
                isActive={pathname === "/contributions" || pathname.startsWith("/contributions/")}
                render={<Link to="/contributions" onClick={() => setOpenMobile(false)} />}
              >
                <IconPullRequest aria-hidden="true" />
                <span>Contributions</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Drafts"
                isActive={pathname === "/drafts"}
                render={<Link to="/drafts" onClick={() => setOpenMobile(false)} />}
              >
                <IconNote aria-hidden="true" />
                <span>Drafts</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Marketplace"
                render={<Link to="/marketplace/agents" onClick={() => setOpenMobile(false)} />}
              >
                <IconStore aria-hidden="true" />
                <span>Marketplace</span>
              </SidebarMenuButton>
              {updates > 0 && (
                <SidebarMenuBadge>
                  <span className="sr-only">Updates available: </span>
                  {updates}
                </SidebarMenuBadge>
              )}
            </SidebarMenuItem>
            {pages
              .filter((page) => page.sidebar && page.sidebar !== "more")
              .map((page) => (
                <PluginPageLink key={page.key} page={page} pathname={pathname} />
              ))}
            <MoreNavigation pages={pages.filter((page) => page.sidebar === "more")} />
          </SidebarMenu>
        </SidebarGroup>
        <AgentsGroup view={view} />
        <MissionsSection
          view={view}
          activity={activity}
          openGroups={openProjects}
          onGroupOpenChange={onProjectOpenChange}
        />
      </nav>
    </SidebarContent>
  );
}

export function Navigation({ view }: { view: DesktopView }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const [openProjects, setOpenProjects] = useState<ReadonlySet<string>>(
    () => new Set([noProjectGroup]),
  );

  const { servers } = useDesktopState();
  const activeMission = [
    ...(view.status === "ready" ? view.snapshot.missions : []),
    ...servers.flatMap((server) => server.snapshot?.missions ?? []),
  ].find((mission) => pathname === `/missions/${mission.id}`);

  const activeGroup = activeMission && (activeMission.projectId ?? noProjectGroup);

  useEffect(() => {
    if (!activeGroup) return;
    setOpenProjects((current) =>
      current.has(activeGroup) ? current : new Set([...current, activeGroup]),
    );
  }, [activeGroup, pathname]);

  const snapshot = view.status === "ready" ? view.snapshot : undefined;

  useEffect(() => {
    if (!snapshot) return;
    const missionIds = snapshot.missions.map((mission) => mission.id);
    const active = new Set(snapshot.activity.map((entry) => entry.missionId));

    usePullRequestStore.getState().observeMissions(missionIds, active);
    observeWorkspaceRefreshes(missionIds, active);
  }, [snapshot]);

  useEffect(() => {
    const revalidate = () => usePullRequestStore.getState().revalidate();

    window.addEventListener("focus", revalidate);

    return () => window.removeEventListener("focus", revalidate);
  }, []);

  const setProjectOpen = (projectId: string, open: boolean) =>
    setOpenProjects((current) => {
      const next = new Set(current);

      if (open) next.add(projectId);
      else next.delete(projectId);

      return next;
    });

  useMarketplaceData();

  const inMarketplace = pathname === "/marketplace" || pathname.startsWith("/marketplace/");
  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");

  return (
    <Sidebar collapsible="icon">
      <ChefHeader />
      {inMarketplace ? (
        <MarketplaceNavigation pathname={pathname} />
      ) : inSettings ? (
        <SettingsNavigation pathname={pathname} />
      ) : (
        <SidebarSelection>
          <MainNavigation
            view={view}
            openProjects={openProjects}
            onProjectOpenChange={setProjectOpen}
          />
          <ArchivedMissions view={view} />
        </SidebarSelection>
      )}
    </Sidebar>
  );
}
