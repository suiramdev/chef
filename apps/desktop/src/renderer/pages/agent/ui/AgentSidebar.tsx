import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import {
  botAvatar,
  missionActivityStatuses,
  type Bot,
  type Mission,
  type Project,
} from "@chef/domain";
import { Item, ItemGroup } from "@chef/ui/components/item";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { Link } from "@tanstack/react-router";

import { MissionStatusIcon } from "../../../entities/mission";
import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { AgentAvatarBadge, type AgentMood } from "../../../shared/ui/agent-avatar";
import { ActivityOverview } from "../../../widgets/activity-overview";
import { AgentDetails } from "./AgentDetails";

const agentSidebarTabs = ["missions", "activity", "details"] as const;

export type AgentSidebarTab = (typeof agentSidebarTabs)[number];

const tabTitles: Record<AgentSidebarTab, string> = {
  missions: "Missions",
  activity: "Activity",
  details: "Details",
};

function MissionGroup({
  title,
  missions,
}: {
  title: "In progress" | "Completed";
  missions: ReadonlyArray<Mission>;
}) {
  const { view } = useDesktopState();
  const now = useMinuteClock();

  if (missions.length === 0) return null;
  const projects = view.status === "ready" ? view.snapshot.projects : [];

  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {title}
        <span className="tabular-nums">{missions.length}</span>
      </h3>
      <ItemGroup>
        {missions.map((mission) => {
          const project = projects.find((item) => item.id === mission.projectId)?.name;
          const elapsed = formatCompactRelativeTime(mission.lastActivityAt, now);

          return (
            <div key={mission.id} role="listitem">
              <Item
                size="sm"
                aria-label={mission.name}
                render={<Link to="/missions/$missionId" params={{ missionId: mission.id }} />}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{mission.name}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <MissionStatusIcon status={title} />
                    <span className="truncate">{project ?? "No project"}</span>
                    {title === "Completed" && (
                      <span className="shrink-0">
                        · {elapsed === "now" ? "just now" : `${elapsed} ago`}
                      </span>
                    )}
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
      </ItemGroup>
    </section>
  );
}

function AgentMissions({ agent }: { agent: Bot }) {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const working = missionActivityStatuses(view.snapshot.activity);
  const missions = view.snapshot.missions
    .filter((mission) => mission.ownerBotId === agent.id && mission.archivedAt === null)
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  if (missions.length === 0)
    return (
      <p className="p-4 text-sm text-muted-foreground">{agent.name} doesn’t own a mission yet.</p>
    );

  return (
    <div className="space-y-5 p-3">
      <MissionGroup
        title="In progress"
        missions={missions.filter((mission) => working.has(mission.id))}
      />
      <MissionGroup
        title="Completed"
        missions={missions.filter((mission) => !working.has(mission.id))}
      />
    </div>
  );
}

export function AgentSidebar({
  id,
  agent,
  projects,
  tab,
  onTabChange,
  onDelete,
  mood,
}: {
  id: string;
  agent: Bot;
  mood: AgentMood | undefined;
  projects: ReadonlyArray<Project>;
  tab: AgentSidebarTab;
  onTabChange(tab: AgentSidebarTab): void;
  onDelete(): void;
}) {
  return (
    <aside
      id={id}
      aria-label="Agent sidebar"
      className="absolute inset-y-0 right-0 z-10 flex w-90 shrink-0 flex-col border-l bg-background @2xl:static"
    >
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = agentSidebarTabs.find((item) => item === value);

          if (next) onTabChange(next);
        }}
        className="min-h-0 flex-1"
      >
        <div className="-mb-2 flex shrink-0 flex-col items-center gap-4 border-b px-3 pt-6 pb-2">
          <AgentAvatarBadge avatar={botAvatar(agent)} mood={mood} large className="size-14" />
          <div className="max-w-full min-w-0 text-center">
            <h2 className="truncate text-base font-semibold">{agent.name}</h2>
            <p className="truncate text-sm text-muted-foreground">{agent.title}</p>
          </div>
          <TabsList size="compact" aria-label={`${agent.name} views`}>
            {agentSidebarTabs.map((value) => (
              <TabsTrigger key={value} value={value}>
                {tabTitles[value]}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="missions" className="flex min-h-0 flex-col">
          <ScrollArea className="min-h-0 flex-1">
            <AgentMissions agent={agent} />
          </ScrollArea>
        </TabsContent>
        <TabsContent value="activity" className="flex min-h-0 flex-col">
          <ScrollArea className="min-h-0 flex-1">
            <ActivityOverview projects={projects} agent={agent} compact />
          </ScrollArea>
        </TabsContent>
        <TabsContent value="details" className="flex min-h-0 flex-col">
          <AgentDetails agent={agent} projects={projects} onDelete={onDelete} />
        </TabsContent>
      </Tabs>
    </aside>
  );
}
