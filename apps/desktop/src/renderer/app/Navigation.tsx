import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconEditSmall1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEditSmall1";
import { IconNoteText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNoteText";
import { IconPieChart1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPieChart1";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
import { IconSettingsSliderHor } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsSliderHor";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import {
  missionActivityStatuses,
  type Bot,
  type Project,
  type Mission,
  type MissionActivity,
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
  DropdownMenuItem,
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
import { usePullRequestStore } from "../shared/model";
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

function ProjectEntry({
  project,
  missions,
  activity,
  open,
  onOpenChange,
}: {
  project: Project;
  missions: ReadonlyArray<Mission>;
  activity: ReadonlyMap<string, MissionActivity["status"]>;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { state, isMobile, setOpen: setSidebarOpen, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);

  const newMission: ProjectMenuAction = {
    label: "New mission",
    Icon: IconPlusMedium,
    link: (
      <Link
        to="/"
        search={{ projectId: project.id }}
        state={() => ({ newMissionDraft: crypto.randomUUID() })}
        onClick={() => setOpenMobile(false)}
      />
    ),
  };

  const moreActions: ReadonlyArray<ProjectMenuAction> = [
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
  ];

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
            tooltip={project.name}
            render={<ContextMenuTrigger render={<CollapsibleTrigger />} />}
          >
            <ProjectIcon project={project}>
              <RepositoryIcon
                repository={project.repositories.length === 1 ? project.repositories[0] : undefined}
              />
            </ProjectIcon>
            <span className="min-w-0 truncate">{project.name}</span>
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
                        aria-label={`More actions for ${project.name}`}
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
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`New mission in ${project.name}`}
                  render={newMission.link}
                />
              }
            >
              <IconPlusMedium aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>New mission</TooltipContent>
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
        <SidebarGroup>
          <div className="flex items-center justify-between pr-1 group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel className="h-7">Projects</SidebarGroupLabel>
            <ProjectDrawer
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Add project"
                  disabled={view.status !== "ready"}
                >
                  <IconPlusMedium aria-hidden="true" />
                </Button>
              }
            />
          </div>
          <SidebarGroupContent>
            <SidebarMenu>
              {view.status === "ready" &&
                view.snapshot.projects
                  .filter((project) => project.archivedAt === null)
                  .map((project) => (
                    <ProjectEntry
                      key={project.id}
                      project={project}
                      missions={view.snapshot.missions.filter(
                        (mission) =>
                          mission.projectId === project.id && mission.archivedAt === null,
                      )}
                      activity={activity}
                      open={openProjects.has(project.id)}
                      onOpenChange={(open) => onProjectOpenChange(project.id, open)}
                    />
                  ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </nav>
    </SidebarContent>
  );
}

export function Navigation({ view }: { view: DesktopView }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const [openProjects, setOpenProjects] = useState<ReadonlySet<string>>(() => new Set());
  const activeProjectId =
    view.status === "ready"
      ? view.snapshot.missions.find((mission) => pathname === `/missions/${mission.id}`)?.projectId
      : undefined;

  useEffect(() => {
    if (!activeProjectId) return;
    setOpenProjects((current) =>
      current.has(activeProjectId) ? current : new Set([...current, activeProjectId]),
    );
  }, [activeProjectId, pathname]);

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
