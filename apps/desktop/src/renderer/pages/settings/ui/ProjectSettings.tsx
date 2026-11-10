import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconChevronLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronLeft";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconPencilLine } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencilLine";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";

import { ProjectIcon } from "../../../entities/project";
import { RepositoryIcon } from "../../../entities/repository";
import { ProjectDrawer } from "../../../features/manage-project";
import { desktop, useDesktopState } from "../../../shared/api";
import { remoteLabel, repositorySummary } from "../lib/repositories";
import { BaseBranchSetting } from "./BaseBranchSetting";
import { ProjectMenu, setProjectArchived } from "./ProjectActions";
import { RelocateRepositoryDialog } from "./RelocateRepositoryDialog";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

const providerNames = {
  github: "GitHub",
  gitlab: "GitLab",
  gitea: "Gitea / Codeberg",
  forgejo: "Forgejo",
} as const;

export function ProjectSettings({ projectId }: { projectId: string }) {
  const { view } = useDesktopState();
  const project =
    view.status === "ready"
      ? view.snapshot.projects.find((item) => item.id === projectId)
      : undefined;

  useEffect(() => {
    if (!project) return;
    void desktop
      .request({ type: "select-project", projectId: project.id })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [project?.id]);

  if (view.status !== "ready") return null;

  const back = (
    <Button
      variant="ghost"
      size="sm"
      render={<Link to="/settings/projects" aria-label="Back to projects" />}
      className="text-muted-foreground"
    >
      <IconChevronLeft aria-hidden="true" />
      Projects
    </Button>
  );

  if (!project)
    return (
      <SettingsPage back={back} title="Project not found">
        <p role="alert" className="text-sm text-muted-foreground">
          This project isn’t available. Find your projects in the list.
        </p>
      </SettingsPage>
    );

  return (
    <SettingsPage
      back={back}
      eyebrow={project.archivedAt === null ? "Projects" : "Archive"}
      title={
        project.archivedAt === null ? (
          project.name
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            {project.name}
            <Badge variant="secondary">Archived</Badge>
          </span>
        )
      }
      description={repositorySummary(project)}
      icon={
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40 [&_img]:size-6 [&_svg]:size-5"
        >
          <ProjectIcon project={project}>
            <RepositoryIcon
              repository={project.repositories.length === 1 ? project.repositories[0] : undefined}
            />
          </ProjectIcon>
        </span>
      }
      actions={
        <>
          {project.archivedAt === null ? (
            <Button size="sm" render={<Link to="/" search={{ projectId: project.id }} />}>
              New mission
            </Button>
          ) : (
            <Button size="sm" onClick={() => void setProjectArchived(project, false)}>
              <IconArrowRotateCounterClockwise aria-hidden="true" />
              Restore
            </Button>
          )}
          <ProjectDrawer
            key={project.id}
            project={project}
            trigger={
              <Button type="button" variant="outline" size="sm">
                <IconPencilLine aria-hidden="true" />
                Edit project
              </Button>
            }
          />
          <ProjectMenu project={project} />
        </>
      }
    >
      <SettingsSection
        title="Repositories"
        description="Local checkouts in this project. New worktrees start from each one’s base branch, and pull requests target it."
        action={
          <ProjectDrawer
            key={`${project.id}-attach`}
            project={project}
            trigger={
              <Button type="button" variant="ghost" size="sm">
                <IconPlusMedium aria-hidden="true" />
                Add repository
              </Button>
            }
          />
        }
      >
        {project.repositories.length === 0 ? (
          <div className={settingsCard}>
            <SettingsRow
              icon={<IconFolder1 />}
              title="No repositories yet"
              description="Add an existing local repository or clone one from Git."
            />
          </div>
        ) : (
          <ul aria-label="Project repositories" className={settingsCard}>
            {project.repositories.map((repository) => (
              <li key={repository.id}>
                <SettingsRow
                  icon={<RepositoryIcon repository={repository} />}
                  title={repository.name}
                  description={
                    <>
                      <span className="block truncate" title={repository.repositoryPath}>
                        {repository.repositoryPath}
                      </span>
                      {repository.remoteUrl && (
                        <span className="block truncate" title={repository.remoteUrl}>
                          {repository.provider && `${providerNames[repository.provider]} · `}
                          {remoteLabel(repository.remoteUrl)}
                        </span>
                      )}
                    </>
                  }
                >
                  <div className="flex shrink-0 items-center gap-1">
                    <BaseBranchSetting projectId={project.id} repository={repository} />
                    <RelocateRepositoryDialog project={project} repository={repository} />
                  </div>
                </SettingsRow>
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
