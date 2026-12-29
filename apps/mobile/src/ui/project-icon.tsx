import type { Project } from "@chef/domain";

import { ProjectIconView } from "./project-icon-view";

export function ProjectIcon({
  project,
}: {
  readonly project: Pick<Project, "image" | "repositories"> | null;
}) {
  const repository = project?.repositories.length === 1 ? project.repositories[0] : undefined;

  return (
    <ProjectIconView
      image={project?.image}
      avatar={repository?.avatarUrl}
      forge={repository?.provider}
      empty={!project}
    />
  );
}
