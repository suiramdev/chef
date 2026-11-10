import type { Repository } from "@chef/domain";
import { create } from "zustand";

import { desktop, userMessage } from "../api";

export interface RepositoryBranches {
  current: string | null;
  defaultBranch: string | null;
  branches: ReadonlyArray<string>;
  checkedOut: ReadonlyArray<string>;
}

export interface RepositoryBranchesLoad {
  repositoryPath: string;
  listed?: RepositoryBranches;
  loading: boolean;
  error?: string;
}

const remoteFreshFor = 60_000;

let run = 0;
const generation = new Map<string, number>();
const remoteReadAt = new Map<string, number>();

type RepositoryBranchesState = {
  repositories: Partial<Record<string, RepositoryBranchesLoad>>;
  load(projectId: string, repository: Pick<Repository, "id" | "repositoryPath">): void;
};

// SAFETY: a picker shows the last listing at once and revalidates behind it: local refs answer in milliseconds, then origin is fetched at most once a minute, so reopening a picker never waits on the network.
export const useRepositoryBranchesStore = create<RepositoryBranchesState>()((set, get) => {
  function update(repositoryId: string, change: Partial<RepositoryBranchesLoad>) {
    set((state) => {
      const current = state.repositories[repositoryId];

      return current
        ? { repositories: { ...state.repositories, [repositoryId]: { ...current, ...change } } }
        : state;
    });
  }

  return {
    repositories: {},
    load(projectId, { id, repositoryPath }) {
      const known = get().repositories[id];
      const samePath = known?.repositoryPath === repositoryPath;

      if (samePath && known.loading) return;
      if (!samePath) remoteReadAt.delete(id);

      const request = ++run;
      const read = remoteReadAt.get(id);
      const remote = read === undefined || Date.now() - read >= remoteFreshFor;
      const latest = () => generation.get(id) === request;

      generation.set(id, request);
      set((state) => ({
        repositories: {
          ...state.repositories,
          [id]: {
            repositoryPath,
            listed: samePath ? known.listed : undefined,
            loading: true,
            error: samePath ? known.error : undefined,
          },
        },
      }));

      void (async () => {
        let listedLocally = false;

        try {
          const local = await desktop.repositoryBranches(projectId, id, { local: true });

          if (!latest()) return;
          listedLocally = true;
          update(id, { listed: local, loading: remote, error: undefined });

          if (!remote) return;
          const fetched = await desktop.repositoryBranches(projectId, id);

          if (!latest()) return;
          remoteReadAt.set(id, Date.now());
          update(id, { listed: fetched, loading: false, error: undefined });
        } catch (failure) {
          if (!latest()) return;
          update(
            id,
            listedLocally
              ? { loading: false }
              : { listed: undefined, loading: false, error: userMessage(failure) },
          );
        }
      })();
    },
  };
});
