import { forgeRepositoryKey, forgeRepositoryTarget } from "@chef/client-runtime/forge-repository";
import type { ForgeRepositoryTarget, Mission, Project } from "@chef/domain";
import { Option } from "effect";

import { useDesktopState } from "../../../shared/api";

export type ProjectForgeRepository = {
  key: string;
  target: ForgeRepositoryTarget;
  repositoryIds: ReadonlyArray<string>;
};

export function forgeRepositories(
  projects: ReadonlyArray<Project>,
): ReadonlyArray<ProjectForgeRepository> {
  const found = projects
    .filter((project) => project.archivedAt === null)
    .flatMap((project) => project.repositories)
    .flatMap((repository) =>
      Option.match(forgeRepositoryTarget(repository), {
        onNone: () => [],
        onSome: (target) =>
          target.provider === "github" || target.provider === "gitlab"
            ? [{ key: forgeRepositoryKey(target), target, repositoryId: repository.id }]
            : [],
      }),
    );

  return [...Map.groupBy(found, (entry) => entry.key)]
    .flatMap(([key, entries]) => {
      const [first] = entries;

      return first
        ? [{ key, target: first.target, repositoryIds: entries.map((entry) => entry.repositoryId) }]
        : [];
    })
    .toSorted((left, right) => left.target.repository.localeCompare(right.target.repository));
}

export function useForgeRepositories(): ReadonlyArray<ProjectForgeRepository> {
  const { view } = useDesktopState();

  return view.status === "ready" ? forgeRepositories(view.snapshot.projects) : [];
}

export function mostRecentRepository(
  repositories: ReadonlyArray<ProjectForgeRepository>,
  missions: ReadonlyArray<Mission>,
): ProjectForgeRepository | undefined {
  const lastActivity = (repository: ProjectForgeRepository) => {
    const [latest] = missionBranches(missions, repository).values();

    return latest?.lastActivityAt ?? "";
  };

  return repositories.toSorted((left, right) =>
    lastActivity(right).localeCompare(lastActivity(left)),
  )[0];
}

export function missionBranches(
  missions: ReadonlyArray<Mission>,
  { repositoryIds }: ProjectForgeRepository,
): ReadonlyMap<string, Mission> {
  const branches = new Map<string, Mission>();
  const recent = missions
    .filter((mission) => mission.archivedAt === null)
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  for (const mission of recent)
    for (const { repositoryId, branch } of mission.workspaces)
      if (branch && repositoryIds.includes(repositoryId) && !branches.has(branch))
        branches.set(branch, mission);

  return branches;
}
