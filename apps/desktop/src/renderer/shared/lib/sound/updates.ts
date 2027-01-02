import { isMissionUnread, type Mission, type Thread, type WaitingApproval } from "@chef/domain";

export type MissionActivity = Pick<Mission, "id" | "lastActivityAt" | "lastReadAt" | "archivedAt">;

export type ThreadReadState = Pick<Thread, "missionId" | "lastActivityAt" | "lastReadAt">;

export type ActivityLog = ReadonlyMap<string, string>;

export function activityLog(missions: ReadonlyArray<MissionActivity>): ActivityLog {
  return new Map(missions.map((mission) => [mission.id, mission.lastActivityAt]));
}

export function receivedUpdates(
  previous: ActivityLog | undefined,
  missions: ReadonlyArray<MissionActivity>,
  threads: ReadonlyArray<ThreadReadState>,
  watching: string | null,
): string[] {
  if (!previous) return [];

  return missions
    .filter((mission) => {
      const before = previous.get(mission.id);

      return (
        before !== undefined &&
        before !== mission.lastActivityAt &&
        mission.archivedAt === null &&
        mission.id !== watching &&
        isMissionUnread(mission, threads)
      );
    })
    .map((mission) => mission.id);
}

export function newApprovals(
  previous: ReadonlySet<string> | undefined,
  waiting: ReadonlyArray<Pick<WaitingApproval, "approvalId">>,
): boolean {
  return previous !== undefined && waiting.some(({ approvalId }) => !previous.has(approvalId));
}
