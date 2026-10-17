import type { Thread, WorkspacePullRequest } from "@chef/domain";
import { useEffect } from "react";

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
