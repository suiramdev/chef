import type { Repository, Thread, WorkspacePullRequest } from "@chef/domain";
import { useEffect } from "react";

import { forgeKindOf, type ForgeCopyKind } from "../../../shared/lib/forge-copy";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";

export type ThreadPullRequests = {
  loading: boolean;
  error: string | undefined;
  pullRequests: ReadonlyArray<WorkspacePullRequest> | undefined;
  created: ReadonlyArray<string>;
  refresh(): void;
};

export function useThreadPullRequests(thread: Thread, maxAge = 0): ThreadPullRequests {
  const workspaces = workspacesKey(thread);
  const load = usePullRequestStore((store) => store.threads[thread.id]);
  const current = load?.workspaces === workspaces ? load : undefined;

  useEffect(() => {
    if (workspaces) usePullRequestStore.getState().load(thread.id, workspaces, maxAge);
  }, [thread.id, workspaces, maxAge]);

  return {
    loading: current?.loading ?? true,
    error: current?.error,
    pullRequests: current?.pullRequests,
    created: current?.created ?? [],
    refresh: () => usePullRequestStore.getState().load(thread.id, workspaces, 0),
  };
}

export function threadForge(
  thread: Pick<Thread, "workspaces">,
  repositories: ReadonlyArray<Pick<Repository, "id" | "provider">>,
  pullRequests: ReadonlyArray<WorkspacePullRequest> | undefined,
): ForgeCopyKind {
  return forgeKindOf(
    thread.workspaces.map(
      ({ repositoryId }) =>
        pullRequests?.find((entry) => entry.repositoryId === repositoryId)?.provider ??
        repositories.find((repository) => repository.id === repositoryId)?.provider,
    ),
  );
}
