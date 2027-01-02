import { type Mission, missionActivityStatuses } from "@chef/domain";
import type { Snapshot } from "@chef/protocol";

export function agentMissions(
  snapshot: Pick<Snapshot, "missions" | "activity">,
  botId: string,
): { running: ReadonlyArray<Mission>; completed: ReadonlyArray<Mission> } {
  const working = missionActivityStatuses(snapshot.activity);
  const missions = snapshot.missions
    .filter((mission) => mission.ownerBotId === botId && mission.archivedAt === null)
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  return {
    running: missions.filter((mission) => working.has(mission.id)),
    completed: missions.filter((mission) => !working.has(mission.id)),
  };
}

export type AgentWork = {
  working: boolean;
  startedAt: number | undefined;
  missions: ReadonlyArray<Mission>;
};

export function agentWork(
  snapshot: Pick<Snapshot, "missions" | "activity" | "chatActivity">,
  botId: string,
): AgentWork {
  const { running } = agentMissions(snapshot, botId);
  const chat = snapshot.chatActivity.find((entry) => entry.botId === botId);
  const ids = new Set<string>(running.map((mission) => mission.id));
  const activity = chat ? [chat] : snapshot.activity.filter((entry) => ids.has(entry.missionId));
  const starts = activity.flatMap(({ startedAt }) => (startedAt ? [Date.parse(startedAt)] : []));

  return {
    working: chat !== undefined || running.length > 0,
    startedAt: starts.length > 0 ? Math.min(...starts) : undefined,
    missions: running,
  };
}
