import type { Mission, Project } from "@chef/domain";

export function listedMissions<M extends Pick<Mission, "projectId" | "archivedAt">>(snapshot: {
  readonly missions: ReadonlyArray<M>;
  readonly projects: ReadonlyArray<Pick<Project, "id" | "archivedAt">>;
}): ReadonlyArray<M> {
  const projects = new Set(
    snapshot.projects.flatMap(({ id, archivedAt }) => (archivedAt === null ? [id] : [])),
  );

  return snapshot.missions.filter(
    ({ archivedAt, projectId }) =>
      archivedAt === null && (projectId === null || projects.has(projectId)),
  );
}
