import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconCircleDashed } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDashed";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconEditSmall1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEditSmall1";
import { IconFolderAddLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderAddLeft";
import { IconNoteText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNoteText";
import { IconPieChart1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPieChart1";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
import { IconSettingsSliderHor } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsSliderHor";
import { IconSortArrowUpDown } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSortArrowUpDown";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import {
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
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { Link, useLocation } from "@tanstack/react-router";
import { type ComponentType, type ReactElement, type ReactNode, useEffect, useState } from "react";

import chefLogo from "../../../assets/chef.svg";
import { ProjectIcon } from "../entities/project";
import { RepositoryIcon } from "../entities/repository";
import { AgentSheet, DeleteAgentDialog, type AgentModelControl } from "../features/manage-agent";
import { ProjectDrawer } from "../features/manage-project";
import { ModelSelector } from "../features/select-model";
import { SettingsNavigation } from "../pages/settings";
import { useDesktopState, type DesktopView } from "../shared/api";
import {
  activityPeriod,
  activityPeriods,
  useMinuteClock,
  type ActivityPeriod,
} from "../shared/lib/relative-time";
import { usePullRequestStore, workspacesKey, type MissionPullRequestsLoad } from "../shared/model";
import { AgentAvatarBadge } from "../shared/ui/agent-avatar";
import { MissionNavigationItem } from "./MissionNavigationItem";

type ProjectMenuAction = {
  label: string;
  Icon: typeof IconSettingsSliderHor;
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
  missions,
  activity,
  open,
  onOpenChange,
}: {
  project: Project | null;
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

  const newMission: ProjectMenuAction = {
    label: project ? "New mission" : "New mission without a project",
    Icon: IconPlusMedium,
    link: (
      <Link
        to="/"
        search={{ projectId: project?.id ?? null }}
        state={() => ({ newMissionDraft: crypto.randomUUID() })}
        onClick={() => setOpenMobile(false)}
      />
    ),
  };

  const moreActions: ReadonlyArray<ProjectMenuAction> = project
    ? [
        {
          label: "Project settings",
          Icon: IconSettingsSliderHor,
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
            tooltip={name}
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
              <IconCircleDashed aria-hidden="true" />
            )}
            <span className="min-w-0 truncate">{name}</span>
            <IconChevronRight
              aria-hidden="true"
              className="size-1.5! text-sidebar-foreground group-focus-within/project-row:me-12 group-hover/project-row:me-12 group-data-menu-open/project-row:me-12 group-data-panel-open/menu-button:rotate-90 group-data-[collapsible=icon]:hidden"
            />
          </SidebarMenuButton>
          <ContextMenuContent>
            <ProjectMenuItems actions={[newMission, ...moreActions]} Item={ContextMenuItem} />
          </ContextMenuContent>
        </ContextMenu>
        <div className="absolute top-0.5 right-1 hidden items-center gap-0.5 group-focus-within/project-row:flex group-hover/project-row:flex group-data-menu-open/project-row:flex group-data-[collapsible=icon]:hidden!">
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
                  <IconDotGrid1x3Horizontal aria-hidden="true" />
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
              <IconPlusMedium aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>{newMission.label}</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
        {missions.length === 0 ? (
          <p className="py-1 pr-2 pl-7 text-xs text-sidebar-foreground/60">No missions yet</p>
        ) : (
          <SidebarMenuSub>
            {missions.map((mission) => (
              <MissionNavigationItem
                key={mission.id}
                mission={mission}
                activity={activity.get(mission.id)}
                current={pathname === `/missions/${mission.id}`}
              />
            ))}
          </SidebarMenuSub>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function AgentEntry({ agent, onEdit, onDelete }: { agent: Bot; onEdit(): void; onDelete(): void }) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const actions = [
    { label: "Edit agent", Icon: IconSettingsSliderHor, run: onEdit },
    { label: "Delete agent", Icon: IconTrashCan, run: onDelete },
  ];

  return (
    <SidebarMenuItem>
      <div
        className="group/agent-row relative"
        data-menu-open={dropdownOpen || contextMenuOpen ? "" : undefined}
      >
        <ContextMenu onOpenChange={setContextMenuOpen}>
          <SidebarMenuButton
            size="sm"
            tooltip={`${agent.name} · ${agent.title}`}
            render={
              <ContextMenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={`${agent.name}, ${agent.title}`}
                    onClick={onEdit}
                  />
                }
              />
            }
          >
            <AgentAvatarBadge avatar={botAvatar(agent)} className="size-5" />
            <span className="min-w-0 truncate">{agent.name}</span>
          </SidebarMenuButton>
          <ContextMenuContent>
            {actions.map(({ label, Icon, run }) => (
              <ContextMenuItem key={label} onClick={run}>
                <Icon aria-hidden="true" />
                {label}
              </ContextMenuItem>
            ))}
          </ContextMenuContent>
        </ContextMenu>
        <div className="absolute top-0.5 right-1 hidden items-center group-focus-within/agent-row:flex group-hover/agent-row:flex group-data-menu-open/agent-row:flex group-data-[collapsible=icon]:hidden!">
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
                <IconDotGrid1x3Horizontal aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>More actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent className="w-44">
              {actions.map(({ label, Icon, run }) => (
                <DropdownMenuItem key={label} onClick={run}>
                  <Icon aria-hidden="true" />
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </SidebarMenuItem>
  );
}

const agentModelControl: AgentModelControl = ({ model, onModelChange, disabled }) => (
  <AgentModel model={model} onModelChange={onModelChange} disabled={disabled} />
);

function AgentModel({ model, onModelChange, disabled }: Parameters<AgentModelControl>[0]) {
  const { view } = useDesktopState();
  const accountId =
    view.status === "ready"
      ? (view.snapshot.agentAccounts.find((account) => account.harnessId === "pi")?.id ?? null)
      : null;

  return (
    <ModelSelector
      value={accountId ? { agentAccountId: accountId, model } : null}
      onValueChange={(choice) => onModelChange(choice.model)}
      placeholder="Pi account unavailable"
      disabled={disabled || accountId === null}
      triggerProps={{ "aria-labelledby": "agent-model-label" }}
    />
  );
}

function AgentsGroup({ view }: { view: DesktopView }) {
  const [editing, setEditing] = useState<{ agent?: Bot } | null>(null);
  const [deleting, setDeleting] = useState<Bot | null>(null);
  const agents =
    view.status === "ready" ? view.snapshot.bots.filter((bot) => bot.archivedAt === null) : [];

  return (
    <SidebarGroup>
      <div className="flex items-center justify-between pr-1 group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel className="h-7">Agents</SidebarGroupLabel>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Add agent"
                disabled={view.status !== "ready"}
                onClick={() => setEditing({})}
              />
            }
          >
            <IconPlusMedium aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Add agent</TooltipContent>
        </Tooltip>
      </div>
      <SidebarGroupContent>
        {view.status === "ready" && agents.length === 0 ? (
          <p className="py-1 pr-2 pl-2 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
            No agents yet. Messages go to Pi.
          </p>
        ) : (
          <SidebarMenu>
            {agents.map((agent) => (
              <AgentEntry
                key={agent.id}
                agent={agent}
                onEdit={() => setEditing({ agent })}
                onDelete={() => setDeleting(agent)}
              />
            ))}
          </SidebarMenu>
        )}
      </SidebarGroupContent>
      <AgentSheet
        agent={editing?.agent}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        modelControl={agentModelControl}
      />
      {deleting && (
        <DeleteAgentDialog
          agent={deleting}
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
        />
      )}
    </SidebarGroup>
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
      <IconEditSmall1 aria-hidden="true" />
      <span>New mission</span>
    </SidebarMenuButton>
  );
}

const noProjectLabel = "No project";

// SAFETY: Missions outside any Project share one sidebar group; its key can't collide with a Project id, which is a UUID.
const noProjectGroup = "no-project";

const missionSorts = ["project", "activity", "status"] as const;

type MissionSort = (typeof missionSorts)[number];

const missionSortKey = "chef.mission-sort";

const missionSortLabels: Record<MissionSort, string> = {
  project: "By project",
  activity: "By activity",
  status: "By status",
};

const pullRequestSections = ["Open", "Draft", "Merged", "Closed", "No change request"] as const;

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
    : "No change request";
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
        <IconChevronRight
          aria-hidden="true"
          className="size-1.5! text-sidebar-foreground group-data-panel-open/menu-button:rotate-90"
        />
      </SidebarMenuButton>
      <CollapsibleContent>
        <SidebarMenuSub>{children}</SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

function readMissionSort(): MissionSort {
  const stored = localStorage.getItem(missionSortKey);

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
  const pathname = useLocation({ select: (location) => location.pathname });
  const [sort, setSort] = useState<MissionSort>(readMissionSort);
  const projects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const missions =
    view.status === "ready"
      ? view.snapshot.missions.filter(
          (mission) =>
            mission.archivedAt === null &&
            (mission.projectId === null || projectNames.has(mission.projectId)),
        )
      : [];

  const withoutProject = missions.filter((mission) => mission.projectId === null);
  const now = useMinuteClock();
  const pullRequests = usePullRequestStore((store) => store.missions);
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<string>>(() => new Set());

  const sectionOf = (mission: Mission): ActivityPeriod | PullRequestSection =>
    sort === "status"
      ? pullRequestSection(mission, pullRequests[mission.id])
      : activityPeriod(mission.lastActivityAt, now);

  const sectionOrder: ReadonlyArray<string> =
    sort === "status" ? pullRequestSections : activityPeriods;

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

  // SAFETY: rows load their change requests when they render, but a collapsed section renders none, so sorting by status asks for every Mission up front; load ignores fresh or in-flight requests.
  const statusLoads =
    sort === "status"
      ? missions.map((mission) => `${mission.id}=${workspacesKey(mission)}`).join(";")
      : "";

  useEffect(() => {
    for (const entry of statusLoads ? statusLoads.split(";") : []) {
      const [missionId = "", workspaces = ""] = entry.split("=");

      if (workspaces) usePullRequestStore.getState().load(missionId, workspaces);
    }
  }, [statusLoads]);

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
                        size="xs"
                        aria-label={`Sort missions: ${missionSortLabels[sort].toLowerCase()}`}
                      />
                    }
                  />
                }
              >
                {missionSortLabels[sort]}
                <IconSortArrowUpDown aria-hidden="true" data-icon="inline-end" />
              </TooltipTrigger>
              <TooltipContent>Sort missions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={sort}
                  onValueChange={(next: MissionSort) => changeSort(next)}
                >
                  <DropdownMenuRadioItem value="project" closeOnClick>
                    Project
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="activity" closeOnClick>
                    Activity
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="status" closeOnClick>
                    Status
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <ProjectDrawer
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
                  <IconFolderAddLeft aria-hidden="true" />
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
            <SidebarMenu aria-label={`Missions by ${sort}`}>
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
                        {entries.map((mission) => (
                          <MissionNavigationItem
                            key={mission.id}
                            mission={mission}
                            activity={activity.get(mission.id)}
                            current={pathname === `/missions/${mission.id}`}
                            projectLabel={
                              mission.projectId === null
                                ? noProjectLabel
                                : projectNames.get(mission.projectId)
                            }
                          />
                        ))}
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
            {projects.map((project) => (
              <ProjectEntry
                key={project.id}
                project={project}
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
        <img src={chefLogo} alt="" className="size-6 shrink-0" />
        <span className="group-data-[collapsible=icon]:hidden">chef.</span>
      </Link>
    </SidebarHeader>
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
  const activity = missionActivityStatuses(view.status === "ready" ? view.snapshot.activity : []);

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
                tooltip="Change requests & issues"
                isActive={pathname === "/pull-requests"}
                render={<Link to="/pull-requests" onClick={() => setOpenMobile(false)} />}
              >
                <IconPullRequest aria-hidden="true" />
                <span>Change requests & issues</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Drafts"
                isActive={pathname === "/drafts"}
                render={<Link to="/drafts" onClick={() => setOpenMobile(false)} />}
              >
                <IconNoteText aria-hidden="true" />
                <span>Drafts</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Analytics"
                isActive={pathname === "/analytics"}
                render={<Link to="/analytics" onClick={() => setOpenMobile(false)} />}
              >
                <IconPieChart1 aria-hidden="true" />
                <span>Analytics</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Settings"
                render={<Link to="/settings/general" onClick={() => setOpenMobile(false)} />}
              >
                <IconSettingsGear2 aria-hidden="true" />
                <span>Settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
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

  const activeMission =
    view.status === "ready"
      ? view.snapshot.missions.find((mission) => pathname === `/missions/${mission.id}`)
      : undefined;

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
    usePullRequestStore.getState().observeMissions(
      snapshot.missions.map((mission) => mission.id),
      new Set(snapshot.activity.map((entry) => entry.missionId)),
    );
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

  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");

  return (
    <Sidebar collapsible="icon">
      <ChefHeader />
      {inSettings ? (
        <SettingsNavigation pathname={pathname} />
      ) : (
        <MainNavigation
          view={view}
          openProjects={openProjects}
          onProjectOpenChange={setProjectOpen}
        />
      )}
    </Sidebar>
  );
}
