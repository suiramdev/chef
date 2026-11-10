import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import { IconFolders } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolders";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import type { Mission, Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Input } from "@chef/ui/components/input";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { ProjectIcon } from "../../../entities/project";
import { RepositoryIcon } from "../../../entities/repository";
import { ProjectDrawer } from "../../../features/manage-project";
import { useDesktopState } from "../../../shared/api";
import { plural } from "../../../shared/lib/plural";
import { repositorySummary } from "../lib/repositories";
import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  settingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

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

  const newProject = (
    <ProjectDrawer
      trigger={
        <Button type="button" size="sm">
          <IconPlusMedium aria-hidden="true" />
          New project
        </Button>
      }
    />
  );

  return (
    <SettingsPage
      eyebrow="Workspace"
      title="Projects"
      description="Group the repositories behind each product. Add local checkouts or clone them from Git."
      actions={active.length > 0 && newProject}
    >
      {active.length === 0 ? (
        <div className="rounded-lg border border-dashed">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconFolders />
              </EmptyMedia>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>
                Start from a local repository, a Git remote, or an empty group.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>{newProject}</EmptyContent>
          </Empty>
        </div>
      ) : (
        <div className="space-y-3">
          {active.length > 5 && (
            <Input
              type="search"
              aria-label="Search projects"
              placeholder="Search projects"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="max-w-xs"
            />
          )}
          {visible.length === 0 ? (
            <p role="status" className="px-1 py-4 text-sm text-muted-foreground">
              No projects match “{query.trim()}”.
            </p>
          ) : (
            <ProjectList label="Projects" projects={visible} missions={missions} />
          )}
        </div>
      )}
      {archivedCount > 0 && (
        <div className={settingsCard}>
          <Link to="/settings/archive" className={settingsLinkRow}>
            <SettingsRow
              icon={<IconArchive />}
              title={plural(archivedCount, "archived project")}
              description="Hidden from the sidebar. Restore or delete them from the Archive."
            >
              <SettingsRowChevron />
            </SettingsRow>
          </Link>
        </div>
      )}
    </SettingsPage>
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
    <ul aria-label={label} className={settingsCard}>
      {projects.map((project) => {
        const summaryId = `project-${project.id}-summary`;
        const count = missions.filter(
          (mission) => mission.projectId === project.id && mission.archivedAt === null,
        ).length;

        return (
          <li key={project.id}>
            <Link
              to="/settings/projects/$projectId"
              params={{ projectId: project.id }}
              aria-label={project.name}
              aria-describedby={summaryId}
              className={settingsLinkRow}
            >
              <SettingsRow
                icon={
                  <ProjectIcon project={project}>
                    <RepositoryIcon
                      repository={
                        project.repositories.length === 1 ? project.repositories[0] : undefined
                      }
                    />
                  </ProjectIcon>
                }
                title={project.name}
                description={
                  <span id={summaryId}>
                    {repositorySummary(project)} · {plural(count, "mission")}
                  </span>
                }
              >
                <SettingsRowChevron />
              </SettingsRow>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
