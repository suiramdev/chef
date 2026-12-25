import {
  isMissionUnread,
  type Mission,
  type MissionActivity,
  type PullRequestWatch,
  type Thread,
} from "@chef/domain";

export type AttentionReason = "approval" | "finished" | "pull-request";

export type AttentionMission = Pick<Mission, "id" | "lastActivityAt" | "lastReadAt" | "archivedAt">;

export type ThreadReadState = Pick<Thread, "missionId" | "lastActivityAt" | "lastReadAt">;

export type AttentionEntry = { lastActivityAt: string; approval: boolean; wakeUp?: string };

export type AttentionLog = ReadonlyMap<string, AttentionEntry>;

export type AttentionSignal = { missionId: string; reason: AttentionReason; body?: string };

export const attentionBodies: Record<AttentionReason, string> = {
  approval: "Needs your approval",
  finished: "Finished",
  "pull-request": "Its pull request changed",
};

export type WakeUpLog = ReadonlyMap<string, { readonly id: string; readonly summary: string }>;

export function latestWakeUps(watches: ReadonlyArray<PullRequestWatch>): WakeUpLog {
  const latest = new Map<string, NonNullable<PullRequestWatch["lastWakeUp"]>>();

  for (const { missionId, lastWakeUp } of watches) {
    const known = latest.get(missionId);

    if (lastWakeUp && (!known || known.createdAt < lastWakeUp.createdAt))
      latest.set(missionId, lastWakeUp);
  }

  return latest;
}

export function attentionLog(
  missions: ReadonlyArray<AttentionMission>,
  activityStatuses: ReadonlyMap<string, MissionActivity["status"]>,
  wakeUps: WakeUpLog = new Map(),
): AttentionLog {
  return new Map(
    missions.map((mission) => [
      mission.id,
      {
        lastActivityAt: mission.lastActivityAt,
        approval: activityStatuses.get(mission.id) === "awaiting-approval",
        wakeUp: wakeUps.get(mission.id)?.id,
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
  wakeUps: WakeUpLog = new Map(),
): AttentionSignal[] {
  if (!previous) return [];

  const signals: AttentionSignal[] = [];

  for (const mission of missions) {
    if (mission.archivedAt !== null || mission.id === watching) continue;
    const before = previous.get(mission.id);

    if (!before) continue;
    const wakeUp = wakeUps.get(mission.id);

    if (wakeUp && wakeUp.id !== before.wakeUp)
      signals.push({ missionId: mission.id, reason: "pull-request", body: wakeUp.summary });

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
