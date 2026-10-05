import { IconArrowLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeft";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconEditSmall1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEditSmall1";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
import { IconSettingsSliderHor } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsSliderHor";
import type { Project, Thread } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { Link, useLocation } from "@tanstack/react-router";
import { useState } from "react";

import { RepositoryIcon } from "../entities/repository";
import { CreateThreadDrawer } from "../features/create-thread";
import { ProjectDrawer } from "../features/manage-project";
import { settingsSections } from "../pages/settings";
import type { DesktopView } from "../shared/api";

function ProjectEntry({
  project,
  threads,
  open,
  onOpenChange,
}: {
  project: Project;
  threads: ReadonlyArray<Thread>;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { state, isMobile, setOpen: setSidebarOpen, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        // A compact entry cannot show its Threads: reveal the navigation with this Project open.
        if (state === "collapsed" && !isMobile) {
          setSidebarOpen(true);
          onOpenChange(true);
        } else onOpenChange(next);
      }}
      render={<SidebarMenuItem />}
    >
      <SidebarMenuButton size="sm" tooltip={project.name} render={<CollapsibleTrigger />}>
        <RepositoryIcon
          repository={project.repositories.length === 1 ? project.repositories[0] : undefined}
        />
        <span className="min-w-0 truncate">{project.name}</span>
        <IconChevronRight
          aria-hidden="true"
          className="size-1.5! text-sidebar-foreground group-data-panel-open/menu-button:rotate-90 group-data-[collapsible=icon]:hidden"
        />
      </SidebarMenuButton>
      <SidebarMenuAction
        showOnHover
        title="Project settings"
        render={
          <Link
            to="/settings/projects/$projectId"
            params={{ projectId: project.id }}
            aria-label={`${project.name} settings`}
            onClick={() => setOpenMobile(false)}
          />
        }
      >
        <IconSettingsSliderHor aria-hidden="true" />
      </SidebarMenuAction>
      <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
        {threads.length === 0 ? (
          <p className="py-1 pr-2 pl-7 text-xs text-sidebar-foreground/60">No threads yet</p>
        ) : (
          <SidebarMenuSub>
            {threads.map((thread) => (
              <SidebarMenuSubItem key={thread.id}>
                <SidebarMenuSubButton
                  isActive={pathname === `/threads/${thread.id}`}
                  render={
                    <Link
                      to="/threads/$threadId"
                      params={{ threadId: thread.id }}
                      aria-current={pathname === `/threads/${thread.id}` ? "page" : undefined}
                      onClick={() => setOpenMobile(false)}
                    />
                  }
                >
                  <span>{thread.name}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function NewThread({ disabled }: { disabled: boolean }) {
  return (
    <CreateThreadDrawer
      trigger={
        <SidebarMenuButton size="sm" tooltip="New thread" disabled={disabled}>
          <IconEditSmall1 aria-hidden="true" />
          <span>New thread</span>
        </SidebarMenuButton>
      }
    />
  );
}

function ChefHeader() {
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarHeader className="h-10 justify-center">
      <Link
        to="/"
        aria-label="Chef home"
        onClick={() => setOpenMobile(false)}
        className="flex h-6 items-center gap-2 rounded-md px-1 text-base font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span
          aria-hidden="true"
          className="grid size-6 shrink-0 place-items-center rounded-md bg-primary text-xs text-primary-foreground"
        >
          c
        </span>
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

  return (
    <SidebarContent>
      <nav aria-label="Main">
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <NewThread disabled={view.status !== "ready"} />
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
                view.snapshot.projects.map((project) => (
                  <ProjectEntry
                    key={project.id}
                    project={project}
                    threads={view.snapshot.threads.filter(
                      (thread) => thread.projectId === project.id,
                    )}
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

function SettingsNavigation({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu className="mb-2">
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              tooltip="Exit settings"
              render={
                <Link to="/" aria-label="Exit settings" onClick={() => setOpenMobile(false)} />
              }
            >
              <IconArrowLeft aria-hidden="true" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <nav aria-label="Settings">
          <SidebarMenu>
            {settingsSections.map(({ to, label, icon: Icon }) => {
              const active = pathname === to || pathname.startsWith(`${to}/`);

              return (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton
                    size="sm"
                    isActive={active}
                    tooltip={label}
                    render={
                      <Link
                        to={to}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setOpenMobile(false)}
                      />
                    }
                  >
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </nav>
      </SidebarGroup>
    </SidebarContent>
  );
}

export function Navigation({ view }: { view: DesktopView }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  // Owned here so expanded Projects survive a round trip through Settings.
  const [openProjects, setOpenProjects] = useState<ReadonlySet<string>>(() => new Set());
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
