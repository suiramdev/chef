import type { Repository, Task, WorkspacePullRequest } from "@chef/domain";
import { useEffect } from "react";

import { forgeKindOf, type ForgeCopyKind } from "../../../shared/lib/forge-copy";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";

export type TaskPullRequests = {
  loading: boolean;
  error: string | undefined;
  pullRequests: ReadonlyArray<WorkspacePullRequest> | undefined;
  created: ReadonlyArray<string>;
  refresh(): void;
};

export function useTaskPullRequests(task: Task, maxAge = 0): TaskPullRequests {
  const workspaces = workspacesKey(task);
  const load = usePullRequestStore((store) => store.tasks[task.id]);
  const current = load?.workspaces === workspaces ? load : undefined;

  useEffect(() => {
    if (workspaces) usePullRequestStore.getState().load(task.id, workspaces, maxAge);
  }, [task.id, workspaces, maxAge]);

  return {
    loading: current?.loading ?? true,
    error: current?.error,
    pullRequests: current?.pullRequests,
    created: current?.created ?? [],
    refresh: () => usePullRequestStore.getState().load(task.id, workspaces, 0),
  };
}

export function taskForge(
  task: Pick<Task, "workspaces">,
  repositories: ReadonlyArray<Pick<Repository, "id" | "provider">>,
  pullRequests: ReadonlyArray<WorkspacePullRequest> | undefined,
): ForgeCopyKind {
  return forgeKindOf(
    task.workspaces.map(
      ({ repositoryId }) =>
        pullRequests?.find((entry) => entry.repositoryId === repositoryId)?.provider ??
        repositories.find((repository) => repository.id === repositoryId)?.provider,
    ),
  );
}
