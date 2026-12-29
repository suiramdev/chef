import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import {
  botAvatar,
  missionActivityStatuses,
  type Bot,
  type Mission,
  type Project,
} from "@chef/domain";
import { useId } from "react";

import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { MissionBadges, useHasMissionBadges } from "../../../shared/plugins";
import type { AgentMood } from "../../../shared/ui/agent-avatar";
import { ActivityOverview } from "../../../widgets/activity-overview";
import { AgentDetails } from "./AgentDetails";
import {
  AgentMissionRow,
  AgentMissionsView,
  type AgentSidebarTab,
  AgentSidebarView,
  MissionGroupView,
  NoAgentMissions,
} from "./AgentSidebarView";

function MissionGroup({
  title,
  missions,
}: {
  title: "In progress" | "Completed";
  missions: ReadonlyArray<Mission>;
}) {
  const { view } = useDesktopState();
  const now = useMinuteClock();
  const id = useId();
  const hasBadges = useHasMissionBadges();

  if (missions.length === 0) return null;
  const projects = view.status === "ready" ? view.snapshot.projects : [];

  return (
    <MissionGroupView title={title} count={missions.length}>
      {missions.map((mission) => {
        const elapsed = formatCompactRelativeTime(mission.lastActivityAt, now);

        return (
          <AgentMissionRow
            key={mission.id}
            missionId={mission.id}
            name={mission.name}
            project={projects.find((item) => item.id === mission.projectId)?.name}
            status={title}
            finished={elapsed === "now" ? "just now" : `${elapsed} ago`}
            badges={<MissionBadges mission={mission} id={`${id}-${mission.id}`} />}
            badgesId={hasBadges ? `${id}-${mission.id}` : undefined}
          />
        );
      })}
    </MissionGroupView>
  );
}

function AgentMissions({ agent }: { agent: Bot }) {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const working = missionActivityStatuses(view.snapshot.activity);
  const missions = view.snapshot.missions
    .filter((mission) => mission.ownerBotId === agent.id && mission.archivedAt === null)
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  if (missions.length === 0) return <NoAgentMissions name={agent.name} />;

  return (
    <AgentMissionsView>
      <MissionGroup
        title="In progress"
        missions={missions.filter((mission) => working.has(mission.id))}
      />
      <MissionGroup
        title="Completed"
        missions={missions.filter((mission) => !working.has(mission.id))}
      />
    </AgentMissionsView>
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
    <AgentSidebarView
      id={id}
      name={agent.name}
      title={agent.title}
      avatar={botAvatar(agent)}
      mood={mood}
      tab={tab}
      onTabChange={onTabChange}
      missions={<AgentMissions agent={agent} />}
      activity={<ActivityOverview projects={projects} agent={agent} compact />}
      details={<AgentDetails agent={agent} projects={projects} onDelete={onDelete} />}
    />
  );
}
