import { plural } from "@chef/client-runtime/plural";
import type { Mission, Project } from "@chef/domain";
import { useState } from "react";

import { ProjectIcon } from "../../../entities/project";
import { RepositoryIcon } from "../../../entities/repository";
import { ProjectDrawer } from "../../../features/manage-project";
import { useDesktopState } from "../../../shared/api";
import { repositorySummary } from "../lib/repositories";
import {
  ArchivedProjectsLink,
  FoundProjects,
  NewProjectButton,
  NoProjects,
  ProjectListView,
  ProjectRow,
  ProjectsSettingsView,
} from "./ProjectsSettingsView";

export function ProjectsSettings() {
  const { view } = useDesktopState();
  const [query, setQuery] = useState("");

  if (view.status !== "ready") return null;
  const { projects, missions } = view.snapshot;
  const active = projects.filter((project) => project.archivedAt === null);
  const archivedCount = projects.length - active.length;
  const needle = query.trim().toLocaleLowerCase();
  const visible = needle
    ? active.filter(
        (project) =>
          project.name.toLocaleLowerCase().includes(needle) ||
          project.repositories.some((repository) =>
            repository.name.toLocaleLowerCase().includes(needle),
          ),
      )
    : active;

  const newProject = <ProjectDrawer trigger={<NewProjectButton />} />;

  return (
    <ProjectsSettingsView newProject={active.length > 0 && newProject}>
      {active.length === 0 ? (
        <NoProjects newProject={newProject} />
      ) : (
        <FoundProjects searchable={active.length > 5} query={query} onQueryChange={setQuery}>
          {visible.length > 0 && (
            <ProjectList label="Projects" projects={visible} missions={missions} />
          )}
        </FoundProjects>
      )}
      {archivedCount > 0 && <ArchivedProjectsLink count={archivedCount} />}
    </ProjectsSettingsView>
  );
}

export function ProjectList({
  label,
  projects,
  missions,
}: {
  label: string;
  projects: ReadonlyArray<Project>;
  missions: ReadonlyArray<Mission>;
}) {
  return (
    <ProjectListView label={label}>
      {projects.map((project) => {
        const count = missions.filter(
          (mission) => mission.projectId === project.id && mission.archivedAt === null,
        ).length;

        return (
          <ProjectRow
            key={project.id}
            projectId={project.id}
            name={project.name}
            summary={`${repositorySummary(project)} · ${plural(count, "mission")}`}
            icon={
              <ProjectIcon project={project}>
                <RepositoryIcon
                  repository={
                    project.repositories.length === 1 ? project.repositories[0] : undefined
                  }
                />
              </ProjectIcon>
            }
          />
        );
      })}
    </ProjectListView>
  );
}
