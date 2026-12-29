import type { Project } from "@chef/domain";
import type { ReactNode } from "react";

import { ProjectIconView } from "./ProjectIconView";

export function ProjectIcon({
  project,
  children,
}: {
  project: Pick<Project, "image">;
  children: ReactNode;
}) {
  return <ProjectIconView image={project.image}>{children}</ProjectIconView>;
}
