import type { Project } from "@chef/domain";
import type { ReactNode } from "react";

export function ProjectIcon({
  project,
  children,
}: {
  project: Pick<Project, "image">;
  children: ReactNode;
}) {
  if (!project.image) return children;

  return <img src={project.image} alt="" className="size-5 shrink-0 rounded-sm object-cover" />;
}
