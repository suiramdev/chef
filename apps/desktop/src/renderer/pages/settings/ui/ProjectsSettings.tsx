import { IconFolders } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolders";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import type { Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { ProjectIcon } from "../../../entities/project";
import { RepositoryIcon } from "../../../entities/repository";
import { ProjectDrawer } from "../../../features/manage-project";
import { useDesktopState } from "../../../shared/api";
import { repositorySummary } from "../lib/repositories";
import { SettingsPage } from "./SettingsLayout";

export function ProjectsSettings() {
  const { view } = useDesktopState();
  const [query, setQuery] = useState("");

  if (view.status !== "ready") return null;
  const projects = view.snapshot.projects;
  const needle = query.trim().toLocaleLowerCase();
  const visible = needle
    ? projects.filter(
        (project) =>
          project.name.toLocaleLowerCase().includes(needle) ||
          project.repositories.some((repository) =>
            repository.name.toLocaleLowerCase().includes(needle),
          ),
      )
    : projects;

  const active = visible.filter((project) => project.archivedAt === null);
  const archived = visible.filter((project) => project.archivedAt !== null);

  const newProject = (
    <ProjectDrawer
      trigger={
        <Button type="button" variant="outline" size="sm">
          <IconPlusMedium aria-hidden="true" />
          New project
        </Button>
      }
    />
  );

  return (
    <SettingsPage
      title="Projects"
      description="Group the repositories behind each product. Add local checkouts or clone them from Git."
    >
      {projects.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed px-6 py-12 text-center">
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-lg border bg-card text-muted-foreground"
          >
            <IconFolders className="size-5" />
          </span>
          <h2 className="mt-4 text-sm font-semibold">No projects yet</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Start from a local repository, a Git remote, or an empty group.
          </p>
          <div className="mt-5">{newProject}</div>
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between gap-3">
            <Input
              type="search"
              aria-label="Search projects"
              placeholder="Search projects"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="max-w-xs"
            />
            {newProject}
          </div>
          <div
            aria-hidden="true"
            className="mt-5 grid grid-cols-2 gap-4 px-3 pb-2 text-xs text-muted-foreground"
          >
            <span>Project</span>
            <span>Repositories</span>
          </div>
          {visible.length === 0 ? (
            <p role="status" className="border-t px-3 py-6 text-sm text-muted-foreground">
              No projects match “{query.trim()}”.
            </p>
          ) : (
            <>
              {active.length > 0 && <ProjectList label="Projects" projects={active} />}
              {archived.length > 0 && (
                <section aria-labelledby="archived-projects" className="mt-8">
                  <h2
                    id="archived-projects"
                    className="px-3 pb-2 text-xs font-medium text-muted-foreground"
                  >
                    Archived
                  </h2>
                  <ProjectList label="Archived projects" projects={archived} />
                </section>
              )}
            </>
          )}
        </div>
      )}
    </SettingsPage>
  );
}

function ProjectList({ label, projects }: { label: string; projects: ReadonlyArray<Project> }) {
  return (
    <ul aria-label={label} className="space-y-0.5 border-t pt-1.5">
      {projects.map((project) => {
        const summaryId = `project-${project.id}-repositories`;

        return (
          <li key={project.id}>
            <Link
              to="/settings/projects/$projectId"
              params={{ projectId: project.id }}
              aria-label={project.name}
              aria-describedby={summaryId}
              className="grid min-h-11 grid-cols-2 items-center gap-4 rounded-md px-3 py-1.5 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-md border bg-muted/40 [&_img]:size-4"
                >
                  <ProjectIcon project={project}>
                    <RepositoryIcon
                      repository={
                        project.repositories.length === 1 ? project.repositories[0] : undefined
                      }
                    />
                  </ProjectIcon>
                </span>
                <span className="truncate text-sm font-medium">{project.name}</span>
              </span>
              <span id={summaryId} className="truncate text-sm text-muted-foreground">
                {repositorySummary(project)}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
