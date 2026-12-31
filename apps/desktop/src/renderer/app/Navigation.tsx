import { listedMissions } from "@chef/client-runtime/listed-missions";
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
import { createSheetHandle } from "@chef/ui/components/sheet";
import { useSidebar } from "@chef/ui/components/sidebar";
import { IconProgress } from "@pixilui/icons/react/progress";
import { useLocation } from "@tanstack/react-router";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";

import { missionStatus, type MissionStatus } from "../entities/mission";
import { ProjectIcon } from "../entities/project";
import { RepositoryIcon } from "../entities/repository";
import { DeleteAgentDialog } from "../features/manage-agent";
import { ProjectDrawer } from "../features/manage-project";
import { useInbox } from "../pages/inbox";
import {
  MarketplaceNavigation,
  useMarketplaceData,
  useMarketplaceUpdates,
} from "../pages/marketplace";
import { observeWorkspaceRefreshes } from "../pages/mission";
import { SetupCard } from "../pages/onboarding";
import { SettingsNavigation } from "../pages/settings";
import { type DesktopView, listedServers, type ServerView, useDesktopState } from "../shared/api";
import { useMinuteClock } from "../shared/lib/relative-time";
import { usePullRequestStore, workspacesKey, type MissionPullRequestsLoad } from "../shared/model";
import { type AddedPage, PluginPartIcon, ReplaceableArea, usePluginHost } from "../shared/plugins";
import type { AgentMood } from "../shared/ui/agent-avatar";
import { addAgent, copyAgent, useCopyBlocker } from "../widgets/agent-form";
import { type AgentChatState, AgentEntryView, AgentsGroupView } from "./AgentEntryView";
import { ArchivedMissions } from "./ArchivedMissions";
import { useCommandPaletteStore } from "./command-palette";
import { useHiddenProjectsStore } from "./hidden-projects";
import { MissionNavigationItem } from "./MissionNavigationItem";
import {
  type MissionSort,
  missionSorts,
  MissionSectionEntryView,
  MissionsSectionView,
  ProjectVisibilityItemView,
  StartedMissionsView,
} from "./MissionsSectionView";
import {
  ChefHeaderView,
  FooterLinkView,
  FooterNavigationView,
  MainNavigationView,
  MoreNavigationView,
  MorePageLinkView,
  NavigationView,
  PageLinkView,
} from "./NavigationView";
import { PluginSections } from "./PluginSections";
import { ProjectEntryView } from "./ProjectEntryView";
import { InServer } from "./ServerScope";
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
          <StartedMissionsView name={mission.name}>{started.map(entry)}</StartedMissionsView>
        )}
      </Fragment>
    );
  };

  return missions.filter((mission) => !nested(mission)).map(entry);
}

function ProjectMark({ project }: { project: Project }) {
  return (
    <ProjectIcon project={project}>
      <RepositoryIcon
        repository={project.repositories.length === 1 ? project.repositories[0] : undefined}
      />
    </ProjectIcon>
  );
}

function hideFromSidebar(project: Project) {
  const { hideProject, showProject } = useHiddenProjectsStore.getState();

  hideProject(project.id);
  toast.success(`${project.name} hidden from the sidebar`, {
    action: { label: "Undo", onClick: () => showProject(project.id) },
  });
}

// SAFETY: project null is the group of Missions outside any Project; it has no settings, only a way to start another such Mission.
function ProjectEntry({
  project,
  server,
  missions,
  emptyLabel,
  activity,
  open,
  onOpenChange,
}: {
  project: Project | null;
  server?: ServerView["info"];
  missions: ReadonlyArray<Mission>;
  emptyLabel?: string;
  activity: ReadonlyMap<string, MissionActivity["status"]>;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { state, isMobile, setOpen: setSidebarOpen, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const selectionKey = project && !server ? (`project:${project.id}` as const) : undefined;

  const { selected, bulk } = useSidebarSelection(selectionKey);

  return (
    <ProjectEntryView
      projectId={project?.id ?? null}
      name={project?.name ?? noProjectLabel}
      serverName={server?.name}
      selectionKey={selectionKey}
      selected={selected}
      missions={missions.length}
      emptyLabel={emptyLabel}
      icon={project ? <ProjectMark project={project} /> : <IconProgress aria-hidden="true" />}
      bulkMenu={bulk ? <SelectionMenuItems /> : undefined}
      onHide={project ? () => hideFromSidebar(project) : undefined}
      open={open}
      onOpenChange={(next) => {
        if (state === "collapsed" && !isMobile) {
          setSidebarOpen(true);
          onOpenChange(true);
        } else onOpenChange(next);
      }}
      onNavigate={() => setOpenMobile(false)}
    >
      <MissionTree missions={missions} activity={activity} pathname={pathname} />
    </ProjectEntryView>
  );
}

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
  serverName,
  mood,
  state,
  copyBlocker,
  onDelete,
}: {
  agent: Bot;
  serverName?: string;
  copyBlocker: string | undefined;
  mood: AgentMood;
  state: AgentChatState | undefined;
  onDelete(): void;
}) {
  const { setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const current = pathname === `/agents/${agent.id}`;
  const shown = state === "unread" && current ? undefined : state;
  const { selected, bulk } = useSidebarSelection(`agent:${agent.id}`);

  return (
    <AgentEntryView
      agentId={agent.id}
      name={agent.name}
      title={agent.title}
      serverName={serverName}
      avatar={botAvatar(agent)}
      mood={mood}
      shown={shown}
      current={current}
      selected={selected}
      bulkMenu={bulk ? <SelectionMenuItems /> : undefined}
      copyBlocker={copyBlocker}
      onNavigate={() => setOpenMobile(false)}
      onCopy={() => {
        setOpenMobile(false);
        copyAgent(agent.id);
      }}
      onDelete={onDelete}
    />
  );
}

// SAFETY: the Agents header toggles the section; collapsed, it renders no agent at all.
function AgentsGroup({ view }: { view: DesktopView }) {
  const { setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Bot | null>(null);
  const { servers } = useDesktopState();
  const copyBlocker = useCopyBlocker();
  const places: ReadonlyArray<{ view: DesktopView; server?: ServerView["info"] }> = [
    { view },
    ...listedServers(servers).flatMap(({ info, snapshot }) =>
      snapshot ? [{ view: { status: "ready" as const, snapshot }, server: info }] : [],
    ),
  ];

  const agents = places.flatMap(({ view: there, server }) =>
    there.status === "ready"
      ? there.snapshot.bots.flatMap((agent) =>
          agent.archivedAt === null
            ? [
                {
                  agent,
                  serverName: server?.name,
                  mood: agentMood(there, agent.id),
                  state: agentChatState(there, agent.id),
                },
              ]
            : [],
        )
      : [],
  );

  return (
    <AgentsGroupView
      open={open}
      onOpenChange={setOpen}
      disabled={view.status !== "ready"}
      empty={view.status === "ready" && agents.length === 0}
      onAdd={() => {
        setOpenMobile(false);
        addAgent();
      }}
      dialog={
        deleting && (
          <DeleteAgentDialog
            agent={deleting}
            open
            onOpenChange={(open) => {
              if (!open) setDeleting(null);
            }}
          />
        )
      }
    >
      {agents.map(({ agent, serverName, mood, state }) => (
        <AgentEntry
          key={agent.id}
          agent={agent}
          serverName={serverName}
          mood={mood}
          state={state}
          copyBlocker={copyBlocker(agent.id)}
          onDelete={() => setDeleting(agent)}
        />
      ))}
    </AgentsGroupView>
  );
}

const noProjectLabel = "No project";

// SAFETY: Missions outside any Project share one sidebar group; its key can't collide with a Project id, which is a UUID.
const noProjectGroup = "no-project";

const missionSortKey = "chef.mission-sort";

const showAgentMissionsKey = "chef.show-agent-missions";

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

function readMissionSort(): MissionSort {
  const stored = localStorage.getItem(missionSortKey);

  if (stored === "status") return "pull-request-status";

  return missionSorts.find((sort) => sort === stored) ?? "project";
}

function useStoredToggle(key: string) {
  const [on, setOn] = useState(() => localStorage.getItem(key) !== "false");

  function change(next: boolean) {
    localStorage.setItem(key, String(next));
    setOn(next);
  }

  return [on, change] as const;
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
  const [showAgentMissions, changeShowAgentMissions] = useStoredToggle(showAgentMissionsKey);
  const hiddenProjects = useHiddenProjectsStore((store) => store.hidden);
  const { hideProject, showProject } = useHiddenProjectsStore.getState();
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

  const projects = [
    ...localProjects.map((project) => ({ project, server: undefined })),
    ...remoteProjects,
  ];

  const shownProjects = projects.filter(({ project }) => !hiddenProjects.has(project.id));
  const projectNames = new Map(projects.map(({ project }) => [project.id, project.name]));
  const allMissions = [
    ...(view.status === "ready" ? listedMissions(view.snapshot) : []),
    ...remote.flatMap((server) => (server.snapshot ? listedMissions(server.snapshot) : [])),
  ];

  const missions = allMissions.filter(
    (mission) =>
      (showAgentMissions || mission.ownerBotId === null) &&
      (mission.projectId === null || !hiddenProjects.has(mission.projectId)),
  );

  const empty =
    missions.length === 0 &&
    (sort !== "project" || (view.status === "ready" && shownProjects.length === 0));

  const somethingHidden =
    allMissions.length > missions.length ||
    (sort === "project" && projects.length > shownProjects.length);

  const projectMissions = (projectId: string) =>
    missions.filter((mission) => mission.projectId === projectId);

  const projectEmptyLabel = (projectId: string) =>
    allMissions.some((mission) => mission.projectId === projectId)
      ? "Agent missions are hidden"
      : undefined;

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
    <MissionsSectionView
      sort={sort}
      disabled={view.status !== "ready"}
      showAgentMissions={showAgentMissions}
      projectItems={
        projects.length > 0
          ? projects.map(({ project, server }) => (
              <ProjectVisibilityItemView
                key={project.id}
                name={project.name}
                serverName={server?.name}
                icon={<ProjectMark project={project} />}
                shown={!hiddenProjects.has(project.id)}
                onShownChange={(shown) =>
                  shown ? showProject(project.id) : hideProject(project.id)
                }
              />
            ))
          : undefined
      }
      emptyLabel={
        empty ? (somethingHidden ? "Everything is hidden" : "No missions yet") : undefined
      }
      onSortChange={changeSort}
      onShowAgentMissionsChange={changeShowAgentMissions}
      onNavigate={() => setOpenMobile(false)}
      onAddProject={() => addProject.open(null)}
      renderProjectDrawer={(trigger) => <ProjectDrawer handle={addProject} trigger={trigger} />}
    >
      {sort !== "project" ? (
        sectionOrder.flatMap((section) => {
          const entries = bySection.get(section);
          const key = `${sort}:${section}`;

          return entries
            ? [
                <MissionSectionEntryView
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
                </MissionSectionEntryView>,
              ]
            : [];
        })
      ) : (
        <>
          {withoutProject.length > 0 && (
            <ProjectEntry
              project={null}
              missions={withoutProject}
              activity={activity}
              open={openGroups.has(noProjectGroup)}
              onOpenChange={(open) => onGroupOpenChange(noProjectGroup, open)}
            />
          )}
          {shownProjects.map(({ project, server }) => (
            <ProjectEntry
              key={project.id}
              project={project}
              server={server}
              missions={projectMissions(project.id)}
              emptyLabel={projectEmptyLabel(project.id)}
              activity={activity}
              open={openGroups.has(project.id)}
              onOpenChange={(open) => onGroupOpenChange(project.id, open)}
            />
          ))}
        </>
      )}
    </MissionsSectionView>
  );
}

function ChefHeader() {
  const { setOpenMobile } = useSidebar();

  return <ChefHeaderView onNavigate={() => setOpenMobile(false)} />;
}

const atPage = ({ path }: AddedPage, pathname: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

const isAnalytics = (page: AddedPage) => page.pluginId === "analytics";

// SAFETY: the pages used less often sit under More, which expands in place in the sidebar rather than in a popover.
function MoreNavigation({ pages }: { pages: ReadonlyArray<AddedPage> }) {
  const { state, isMobile, setOpen: setSidebarOpen, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [open, setOpen] = useState(() => pages.some((page) => atPage(page, pathname)));

  return (
    <MoreNavigationView
      open={open}
      onOpenChange={(next) => {
        if (state === "collapsed" && !isMobile) {
          setSidebarOpen(true);
          setOpen(true);
        } else setOpen(next);
      }}
    >
      {pages.map((page) => (
        <MorePageLinkView
          key={page.key}
          title={page.title}
          path={page.path}
          icon={<PluginPartIcon part={page} />}
          active={atPage(page, pathname)}
          onNavigate={() => setOpenMobile(false)}
        />
      ))}
    </MoreNavigationView>
  );
}

function PluginPageLink({ page, pathname }: { page: AddedPage; pathname: string }) {
  const { setOpenMobile } = useSidebar();

  return (
    <PageLinkView
      title={page.title}
      path={page.path}
      icon={<PluginPartIcon part={page} />}
      active={atPage(page, pathname)}
      onNavigate={() => setOpenMobile(false)}
    />
  );
}

function FooterNavigation({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar();
  const updates = useMarketplaceUpdates();
  const { pages } = usePluginHost((state) => state.additions);

  return (
    <FooterNavigationView updates={updates} onNavigate={() => setOpenMobile(false)}>
      {pages.filter(isAnalytics).map((page) => (
        <FooterLinkView
          key={page.key}
          title={page.title}
          path={page.path}
          icon={<PluginPartIcon part={page} />}
          active={atPage(page, pathname)}
          onNavigate={() => setOpenMobile(false)}
        />
      ))}
    </FooterNavigationView>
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
  const inbox = useInbox();
  const { pages } = usePluginHost((state) => state.additions);
  const morePages = pages.filter((page) => page.sidebar === "more" && !isAnalytics(page));
  const { servers } = useDesktopState();
  const activity = missionActivityStatuses([
    ...(view.status === "ready" ? view.snapshot.activity : []),
    ...listedServers(servers).flatMap((server) => server.snapshot?.activity ?? []),
  ]);

  const current =
    pathname === "/"
      ? "new-mission"
      : pathname === "/contributions" || pathname.startsWith("/contributions/")
        ? "contributions"
        : pathname === "/drafts"
          ? "drafts"
          : pathname === "/inbox"
            ? "inbox"
            : undefined;

  return (
    <MainNavigationView
      disabled={view.status !== "ready"}
      current={current}
      inbox={inbox.length}
      onNavigate={() => setOpenMobile(false)}
      onSearch={() => {
        setOpenMobile(false);
        useCommandPaletteStore.getState().show();
      }}
      pages={
        <>
          {pages
            .filter((page) => page.sidebar && page.sidebar !== "more")
            .map((page) => (
              <PluginPageLink key={page.key} page={page} pathname={pathname} />
            ))}
          {morePages.length > 0 && <MoreNavigation pages={morePages} />}
        </>
      }
    >
      <AgentsGroup view={view} />
      <PluginSections />
      <MissionsSection
        view={view}
        activity={activity}
        openGroups={openProjects}
        onGroupOpenChange={onProjectOpenChange}
      />
    </MainNavigationView>
  );
}

export function Navigation({ view }: { view: DesktopView }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { state, isMobile, setOpenMobile } = useSidebar();

  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);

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
    <NavigationView header={<ChefHeader />} footer={!inMarketplace && !inSettings && <SetupCard />}>
      {inMarketplace ? (
        <MarketplaceNavigation pathname={pathname} />
      ) : inSettings ? (
        <SettingsNavigation pathname={pathname} />
      ) : (
        <ReplaceableArea place="sidebar" shared={{ collapsed: state === "collapsed" && !isMobile }}>
          <SidebarSelection>
            <MainNavigation
              view={view}
              openProjects={openProjects}
              onProjectOpenChange={setProjectOpen}
            />
            <ArchivedMissions view={view} />
            <FooterNavigation pathname={pathname} />
          </SidebarSelection>
        </ReplaceableArea>
      )}
    </NavigationView>
  );
}
