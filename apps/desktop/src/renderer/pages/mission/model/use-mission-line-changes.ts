import type { Mission, WorkspaceComparison } from "@chef/domain";
import { useEffect, useState } from "react";

import { desktop } from "../../../shared/api";
import type { MissionPullRequests } from "./use-mission-pull-requests";

type LineChanges = WorkspaceComparison;

const sum = (changes: ReadonlyArray<LineChanges>): LineChanges => ({
  changedFiles: changes.reduce((total, change) => total + change.changedFiles, 0),
  additions: changes.reduce((total, change) => total + change.additions, 0),
  deletions: changes.reduce((total, change) => total + change.deletions, 0),
});

export function useMissionLineChanges(
  mission: Mission,
  { pullRequests, loading }: Pick<MissionPullRequests, "pullRequests" | "loading">,
): LineChanges | null {
  const [compared, setCompared] = useState<{ key: string; changes: LineChanges }>();
  const found = (pullRequests ?? []).flatMap(({ repositoryId, result }) =>
    result.status === "found" ? [{ repositoryId, pullRequest: result.pullRequest }] : [],
  );

  const settled = pullRequests !== undefined || !loading;
  const key = mission.workspaces
    .map(({ repositoryId }) => repositoryId)
    .filter((id) => !found.some(({ repositoryId }) => repositoryId === id))
    .join();

  useEffect(() => {
    if (!settled || !key) return;
    let current = true;

    Promise.all(key.split(",").map((id) => desktop.compareWorkspace(mission.id, id))).then(
      (changes) => {
        if (current) setCompared({ key, changes: sum(changes) });
      },
      () => {
        if (current) setCompared(undefined);
      },
    );

    return () => {
      current = false;
    };
  }, [mission.id, mission.lastActivityAt, settled, key]);

  if (!settled) return null;
  const published = found.map(({ pullRequest }) => pullRequest);

  if (!key) return published.length > 0 ? sum(published) : null;

  return compared?.key === key ? sum([...published, compared.changes]) : null;
}
