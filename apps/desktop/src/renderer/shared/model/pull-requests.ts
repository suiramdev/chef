import type { PullRequest, Mission, WorkspacePullRequest } from "@chef/domain";
import { create } from "zustand";

import { desktop, userMessage } from "../api";

export interface MissionPullRequestsLoad {
  workspaces: string;
  pullRequests?: ReadonlyArray<WorkspacePullRequest>;
  loading: boolean;
  error?: string;
  stale: boolean;
  created: ReadonlyArray<string>;
}

export const pullRequestsFreshFor = 60_000;
// SAFETY: a failed lookup (offline, gh signed out) stands only briefly, so the next visit asks again instead of showing the error for a full pullRequestsFreshFor.
const failureFreshFor = 5_000;

let run = 0;
const generation = new Map<string, number>();
const readAt = new Map<string, number>();
const failed = new Set<string>();
let activeMissions: ReadonlySet<string> = new Set();

const freshness = (missionId: string, maxAge = pullRequestsFreshFor) =>
  failed.has(missionId) ? Math.min(maxAge, failureFreshFor) : maxAge;

type PullRequestState = {
  missions: Partial<Record<string, MissionPullRequestsLoad>>;
  load(missionId: string, workspaces: string, maxAge?: number): void;
  pullRequestCreated(missionId: string, repositoryId: string, pullRequest: PullRequest): void;
  pullRequestUpdated(missionId: string, repositoryId: string, pullRequest: PullRequest): void;
  observeMissions(missionIds: ReadonlyArray<string>, active: ReadonlySet<string>): void;
  revalidate(): void;
};

export function workspacesKey(mission: Pick<Mission, "workspaces">): string {
  return mission.workspaces
    .map((workspace) => `${workspace.repositoryId}:${workspace.branch ?? ""}`)
    .join(",");
}

export const usePullRequestStore = create<PullRequestState>()((set, get) => {
  function update(
    missionId: string,
    change: (current: MissionPullRequestsLoad) => Partial<MissionPullRequestsLoad>,
  ) {
    set((state) => {
      const current = state.missions[missionId];

      return current
        ? { missions: { ...state.missions, [missionId]: { ...current, ...change(current) } } }
        : state;
    });
  }

  function found(
    current: MissionPullRequestsLoad,
    repositoryId: string,
    pullRequest: PullRequest,
  ): MissionPullRequestsLoad["pullRequests"] {
    return current.pullRequests?.map((entry) =>
      entry.repositoryId === repositoryId
        ? { ...entry, result: { status: "found", pullRequest } }
        : entry,
    );
  }

  return {
    missions: {},
    load(missionId, workspaces, maxAge = Infinity) {
      const current = get().missions[missionId];
      const read = readAt.get(missionId);

      if (current && current.workspaces === workspaces && !current.stale) {
        if (current.loading) return;
        if (read !== undefined && Date.now() - read < freshness(missionId, maxAge)) return;
      }

      const request = ++run;
      generation.set(missionId, request);
      set((state) => ({
        missions: {
          ...state.missions,
          [missionId]: {
            workspaces,
            pullRequests: current?.workspaces === workspaces ? current.pullRequests : undefined,
            loading: true,
            stale: false,
            created: [],
          },
        },
      }));

      void desktop.missionPullRequests(missionId).then(
        (pullRequests) => {
          if (generation.get(missionId) !== request) return;
          readAt.set(missionId, Date.now());
          failed.delete(missionId);
          update(missionId, () => ({ pullRequests, loading: false, error: undefined }));
        },
        (failure) => {
          if (generation.get(missionId) !== request) return;
          readAt.set(missionId, Date.now());
          failed.add(missionId);
          update(missionId, () => ({ loading: false, error: userMessage(failure) }));
        },
      );
    },
    pullRequestCreated(missionId, repositoryId, pullRequest) {
      update(missionId, (current) => ({
        pullRequests: found(current, repositoryId, pullRequest),
        created: [...current.created, repositoryId],
      }));
    },
    pullRequestUpdated(missionId, repositoryId, pullRequest) {
      update(missionId, (current) => ({
        pullRequests: found(current, repositoryId, pullRequest),
        created: current.created.filter((id) => id !== repositoryId),
      }));
    },
    observeMissions(missionIds, active) {
      const ended = [...activeMissions].filter((missionId) => !active.has(missionId));
      const known = new Set(missionIds);
      const { missions } = get();

      activeMissions = active;

      for (const missionId of generation.keys())
        if (!known.has(missionId)) {
          generation.delete(missionId);
          readAt.delete(missionId);
          failed.delete(missionId);
        }

      const forgotten = Object.keys(missions).some((missionId) => !known.has(missionId));
      const invalidated = ended.filter((missionId) => known.has(missionId) && missions[missionId]);

      if (!forgotten && invalidated.length === 0) return;
      set({
        missions: Object.fromEntries(
          Object.entries(missions)
            .filter(([missionId]) => known.has(missionId))
            .map(([missionId, current]) => [
              missionId,
              current && invalidated.includes(missionId) ? { ...current, stale: true } : current,
            ]),
        ),
      });
    },
    revalidate() {
      const now = Date.now();
      const { missions } = get();
      const expired = Object.keys(missions).filter((missionId) => {
        const read = readAt.get(missionId);

        return (
          !missions[missionId]?.loading && read !== undefined && now - read >= freshness(missionId)
        );
      });

      for (const missionId of expired) update(missionId, () => ({ stale: true }));
    },
  };
});
