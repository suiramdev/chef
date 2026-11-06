import { isMissionUnread, type Mission, type MissionActivity, type Thread } from "@chef/domain";

export type AttentionReason = "approval" | "finished";

export type AttentionMission = Pick<Mission, "id" | "lastActivityAt" | "lastReadAt" | "archivedAt">;

export type ThreadReadState = Pick<Thread, "missionId" | "lastActivityAt" | "lastReadAt">;

export type AttentionEntry = { lastActivityAt: string; approval: boolean };

export type AttentionLog = ReadonlyMap<string, AttentionEntry>;

export type AttentionSignal = { missionId: string; reason: AttentionReason };

export const attentionBodies: Record<AttentionReason, string> = {
  approval: "Needs your approval",
  finished: "Finished",
};

export function attentionLog(
  missions: ReadonlyArray<AttentionMission>,
  activityStatuses: ReadonlyMap<string, MissionActivity["status"]>,
): AttentionLog {
  return new Map(
    missions.map((mission) => [
      mission.id,
      {
        lastActivityAt: mission.lastActivityAt,
        approval: activityStatuses.get(mission.id) === "awaiting-approval",
      },
    ]),
  );
}

export function attentionSignals(
  previous: AttentionLog | undefined,
  missions: ReadonlyArray<AttentionMission>,
  threads: ReadonlyArray<ThreadReadState>,
  activityStatuses: ReadonlyMap<string, MissionActivity["status"]>,
  watching: string | null,
): AttentionSignal[] {
  if (!previous) return [];

  const signals: AttentionSignal[] = [];

  for (const mission of missions) {
    if (mission.archivedAt !== null || mission.id === watching) continue;
    const before = previous.get(mission.id);

    if (!before) continue;
    const status = activityStatuses.get(mission.id);

    if (status === "awaiting-approval") {
      if (!before.approval) signals.push({ missionId: mission.id, reason: "approval" });

      continue;
    }

    if (
      status === undefined &&
      before.lastActivityAt !== mission.lastActivityAt &&
      isMissionUnread(mission, threads)
    )
      signals.push({ missionId: mission.id, reason: "finished" });
  }

  return signals;
}
