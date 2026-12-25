import type { Mission, PullRequest, WorkspacePullRequest } from "@chef/domain";
import { useEffect, useSyncExternalStore } from "react";

import { environments } from "./environments";

const freshForMs = 5 * 60_000;
const atOnce = 2;

type Known = { readonly at: number; readonly found: ReadonlyArray<WorkspacePullRequest> };

const known = new Map<string, Known>();
const queue: Array<{ readonly key: string; readonly missionId: string }> = [];
const listeners = new Set<() => void>();
let running = 0;
let version = 0;

const idOf = (key: string, missionId: string) => `${key} ${missionId}`;

function publish() {
  version += 1;

  for (const listener of listeners) listener();
}

async function next(): Promise<void> {
  const job = running < atOnce ? queue.shift() : undefined;

  if (!job) return;
  running += 1;

  await environments
    .call(
      job.key,
      { type: "mission-pull-requests", missionId: job.missionId },
      "mission-pull-requests",
      30_000,
    )
    .then(
      ({ pullRequests }) => {
        known.set(idOf(job.key, job.missionId), { at: Date.now(), found: pullRequests });
        publish();
      },
      () => known.set(idOf(job.key, job.missionId), { at: Date.now(), found: [] }),
    );

  running -= 1;
  void next();
}

export function askPullRequests(key: string, missions: ReadonlyArray<Mission>): void {
  for (const mission of missions) {
    if (mission.workspaces.length === 0) continue;
    const seen = known.get(idOf(key, mission.id));

    if (seen && Date.now() - seen.at < freshForMs) continue;
    if (queue.some((job) => job.key === key && job.missionId === mission.id)) continue;
    known.set(idOf(key, mission.id), { at: Date.now(), found: seen?.found ?? [] });
    queue.push({ key, missionId: mission.id });
    void next();
  }
}

export function pullRequestOf(key: string, missionId: string): PullRequest | null {
  for (const { result } of known.get(idOf(key, missionId))?.found ?? [])
    if (result.status === "found") return result.pullRequest;

  return null;
}

export function usePullRequests(
  wanted: ReadonlyArray<{ readonly key: string; readonly mission: Mission }>,
): void {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => version,
    () => version,
  );

  useEffect(() => {
    for (const { key, mission } of wanted) askPullRequests(key, [mission]);
  }, [wanted]);
}
