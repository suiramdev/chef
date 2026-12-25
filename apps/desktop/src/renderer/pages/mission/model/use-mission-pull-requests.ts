import { forgeKindOf, type ForgeCopyKind } from "@chef/client-runtime/forge-copy";
import type { Repository, Mission, WorkspacePullRequest } from "@chef/domain";
import { useEffect } from "react";

import { pullRequestsFreshFor, usePullRequestStore, workspacesKey } from "../../../shared/model";

export type MissionPullRequests = {
  loading: boolean;
  error: string | undefined;
  pullRequests: ReadonlyArray<WorkspacePullRequest> | undefined;
  created: ReadonlyArray<string>;
  refresh(): void;
};

// SAFETY: a Mission tab re-runs this each time it is shown; within pullRequestsFreshFor the stored lookup stands, and runs ending or the window regaining focus mark it stale. refresh() always asks again.
export function useMissionPullRequests(mission: Mission): MissionPullRequests {
  const workspaces = workspacesKey(mission);
  const load = usePullRequestStore((store) => store.missions[mission.id]);
  const current = load?.workspaces === workspaces ? load : undefined;

  useEffect(() => {
    if (workspaces)
      usePullRequestStore.getState().load(mission.id, workspaces, pullRequestsFreshFor);
  }, [mission.id, workspaces]);

  return {
    loading: current?.loading ?? true,
    error: current?.error,
    pullRequests: current?.pullRequests,
    created: current?.created ?? [],
    refresh: () => usePullRequestStore.getState().load(mission.id, workspaces, 0),
  };
}

export function missionForge(
  mission: Pick<Mission, "workspaces">,
  repositories: ReadonlyArray<Pick<Repository, "id" | "provider">>,
  pullRequests: ReadonlyArray<WorkspacePullRequest> | undefined,
): ForgeCopyKind {
  return forgeKindOf(
    mission.workspaces.map(
      ({ repositoryId }) =>
        pullRequests?.find((entry) => entry.repositoryId === repositoryId)?.provider ??
        repositories.find((repository) => repository.id === repositoryId)?.provider,
    ),
  );
}
