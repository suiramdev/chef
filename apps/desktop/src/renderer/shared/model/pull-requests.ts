import type { PullRequest, Task, WorkspacePullRequest } from "@chef/domain";
import { create } from "zustand";

import { desktop, userMessage } from "../api";

export interface TaskPullRequestsLoad {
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
let activeTasks: ReadonlySet<string> = new Set();

type PullRequestState = {
  tasks: Partial<Record<string, TaskPullRequestsLoad>>;
  load(taskId: string, workspaces: string, maxAge?: number): void;
  pullRequestCreated(taskId: string, repositoryId: string, pullRequest: PullRequest): void;
  pullRequestUpdated(taskId: string, repositoryId: string, pullRequest: PullRequest): void;
  observeTasks(taskIds: ReadonlyArray<string>, active: ReadonlySet<string>): void;
  revalidate(): void;
};

export function workspacesKey(task: Pick<Task, "workspaces">): string {
  return task.workspaces
    .map((workspace) => `${workspace.repositoryId}:${workspace.branch ?? ""}`)
    .join(",");
}

export const usePullRequestStore = create<PullRequestState>()((set, get) => {
  function update(
    taskId: string,
    change: (current: TaskPullRequestsLoad) => Partial<TaskPullRequestsLoad>,
  ) {
    set((state) => {
      const current = state.tasks[taskId];

      return current
        ? { tasks: { ...state.tasks, [taskId]: { ...current, ...change(current) } } }
        : state;
    });
  }

  function found(
    current: TaskPullRequestsLoad,
    repositoryId: string,
    pullRequest: PullRequest,
  ): TaskPullRequestsLoad["pullRequests"] {
    return current.pullRequests?.map((entry) =>
      entry.repositoryId === repositoryId
        ? { ...entry, result: { status: "found", pullRequest } }
        : entry,
    );
  }

  return {
    tasks: {},
    load(taskId, workspaces, maxAge = Infinity) {
      const current = get().tasks[taskId];
      const read = readAt.get(taskId);

      if (current && current.workspaces === workspaces && !current.stale) {
        if (current.loading) return;
        if (read !== undefined && Date.now() - read < maxAge) return;
      }

      const request = ++run;
      generation.set(taskId, request);
      set((state) => ({
        tasks: {
          ...state.tasks,
          [taskId]: {
            workspaces,
            pullRequests: current?.workspaces === workspaces ? current.pullRequests : undefined,
            loading: true,
            stale: false,
            created: [],
          },
        },
      }));

      void desktop.taskPullRequests(taskId).then(
        (pullRequests) => {
          if (generation.get(taskId) !== request) return;
          readAt.set(taskId, Date.now());
          update(taskId, () => ({ pullRequests, loading: false, error: undefined }));
        },
        (failure) => {
          if (generation.get(taskId) !== request) return;
          readAt.set(taskId, Date.now());
          update(taskId, () => ({
            pullRequests: undefined,
            loading: false,
            error: userMessage(failure),
          }));
        },
      );
    },
    pullRequestCreated(taskId, repositoryId, pullRequest) {
      update(taskId, (current) => ({
        pullRequests: found(current, repositoryId, pullRequest),
        created: [...current.created, repositoryId],
      }));
    },
    pullRequestUpdated(taskId, repositoryId, pullRequest) {
      update(taskId, (current) => ({
        pullRequests: found(current, repositoryId, pullRequest),
        created: current.created.filter((id) => id !== repositoryId),
      }));
    },
    observeTasks(taskIds, active) {
      const ended = [...activeTasks].filter((taskId) => !active.has(taskId));
      const known = new Set(taskIds);
      const { tasks } = get();

      activeTasks = active;

      for (const taskId of generation.keys())
        if (!known.has(taskId)) {
          generation.delete(taskId);
          readAt.delete(taskId);
        }

      const forgotten = Object.keys(tasks).some((taskId) => !known.has(taskId));
      const invalidated = ended.filter((taskId) => known.has(taskId) && tasks[taskId]);

      if (!forgotten && invalidated.length === 0) return;
      set({
        tasks: Object.fromEntries(
          Object.entries(tasks)
            .filter(([taskId]) => known.has(taskId))
            .map(([taskId, current]) => [
              taskId,
              current && invalidated.includes(taskId) ? { ...current, stale: true } : current,
            ]),
        ),
      });
    },
    revalidate() {
      const now = Date.now();
      const { tasks } = get();
      const expired = Object.keys(tasks).filter((taskId) => {
        const read = readAt.get(taskId);

        return !tasks[taskId]?.loading && read !== undefined && now - read >= freshFor;
      });

      for (const taskId of expired) update(taskId, () => ({ stale: true }));
    },
  };
});
