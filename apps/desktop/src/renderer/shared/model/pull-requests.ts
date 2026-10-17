import type { PullRequest, Thread, WorkspacePullRequest } from "@chef/domain";
import { create } from "zustand";

import { desktop, userMessage } from "../api";

export interface ThreadPullRequestsLoad {
  workspaces: string;
  pullRequests?: ReadonlyArray<WorkspacePullRequest>;
  loading: boolean;
  error?: string;
  stale: boolean;
  created: ReadonlyArray<string>;
}

const freshFor = 60_000;

let run = 0;
const generation = new Map<string, number>();
const readAt = new Map<string, number>();
let activeThreads: ReadonlySet<string> = new Set();

type PullRequestState = {
  threads: Partial<Record<string, ThreadPullRequestsLoad>>;
  load(threadId: string, workspaces: string, maxAge?: number): void;
  pullRequestCreated(threadId: string, repositoryId: string, pullRequest: PullRequest): void;
  pullRequestUpdated(threadId: string, repositoryId: string, pullRequest: PullRequest): void;
  observeThreads(threadIds: ReadonlyArray<string>, active: ReadonlySet<string>): void;
  revalidate(): void;
};

export function workspacesKey(thread: Pick<Thread, "workspaces">): string {
  return thread.workspaces
    .map((workspace) => `${workspace.repositoryId}:${workspace.branch ?? ""}`)
    .join(",");
}

export const usePullRequestStore = create<PullRequestState>()((set, get) => {
  function update(
    threadId: string,
    change: (current: ThreadPullRequestsLoad) => Partial<ThreadPullRequestsLoad>,
  ) {
    set((state) => {
      const current = state.threads[threadId];

      return current
        ? { threads: { ...state.threads, [threadId]: { ...current, ...change(current) } } }
        : state;
    });
  }

  function found(
    current: ThreadPullRequestsLoad,
    repositoryId: string,
    pullRequest: PullRequest,
  ): ThreadPullRequestsLoad["pullRequests"] {
    return current.pullRequests?.map((entry) =>
      entry.repositoryId === repositoryId
        ? { ...entry, result: { status: "found", pullRequest } }
        : entry,
    );
  }

  return {
    threads: {},
    load(threadId, workspaces, maxAge = Infinity) {
      const current = get().threads[threadId];
      const read = readAt.get(threadId);

      if (current && current.workspaces === workspaces && !current.stale) {
        if (current.loading) return;
        if (read !== undefined && Date.now() - read < maxAge) return;
      }

      const request = ++run;
      generation.set(threadId, request);
      set((state) => ({
        threads: {
          ...state.threads,
          [threadId]: {
            workspaces,
            pullRequests: current?.workspaces === workspaces ? current.pullRequests : undefined,
            loading: true,
            stale: false,
            created: [],
          },
        },
      }));

      void desktop.threadPullRequests(threadId).then(
        (pullRequests) => {
          if (generation.get(threadId) !== request) return;
          readAt.set(threadId, Date.now());
          update(threadId, () => ({ pullRequests, loading: false, error: undefined }));
        },
        (failure) => {
          if (generation.get(threadId) !== request) return;
          readAt.set(threadId, Date.now());
          update(threadId, () => ({
            pullRequests: undefined,
            loading: false,
            error: userMessage(failure),
          }));
        },
      );
    },
    pullRequestCreated(threadId, repositoryId, pullRequest) {
      update(threadId, (current) => ({
        pullRequests: found(current, repositoryId, pullRequest),
        created: [...current.created, repositoryId],
      }));
    },
    pullRequestUpdated(threadId, repositoryId, pullRequest) {
      update(threadId, (current) => ({
        pullRequests: found(current, repositoryId, pullRequest),
        created: current.created.filter((id) => id !== repositoryId),
      }));
    },
    observeThreads(threadIds, active) {
      const ended = [...activeThreads].filter((threadId) => !active.has(threadId));
      const known = new Set(threadIds);
      const { threads } = get();

      activeThreads = active;

      for (const threadId of generation.keys())
        if (!known.has(threadId)) {
          generation.delete(threadId);
          readAt.delete(threadId);
        }

      const forgotten = Object.keys(threads).some((threadId) => !known.has(threadId));
      const invalidated = ended.filter((threadId) => known.has(threadId) && threads[threadId]);

      if (!forgotten && invalidated.length === 0) return;
      set({
        threads: Object.fromEntries(
          Object.entries(threads)
            .filter(([threadId]) => known.has(threadId))
            .map(([threadId, current]) => [
              threadId,
              current && invalidated.includes(threadId) ? { ...current, stale: true } : current,
            ]),
        ),
      });
    },
    revalidate() {
      const now = Date.now();
      const { threads } = get();
      const expired = Object.keys(threads).filter((threadId) => {
        const read = readAt.get(threadId);

        return !threads[threadId]?.loading && read !== undefined && now - read >= freshFor;
      });

      for (const threadId of expired) update(threadId, () => ({ stale: true }));
    },
  };
});
