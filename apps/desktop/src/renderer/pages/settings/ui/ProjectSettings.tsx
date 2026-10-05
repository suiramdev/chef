import { IconChevronLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronLeft";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconPencilLine } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencilLine";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";

import { RepositoryIcon } from "../../../entities/repository";
import { CreateThreadDrawer } from "../../../features/create-thread";
import { ProjectDrawer } from "../../../features/manage-project";
import { desktop, useDesktopState } from "../../../shared/api";
import { repositorySummary } from "../lib/repositories";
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
      title={project.name}
      description={repositorySummary(project)}
      icon={
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40 [&_img]:size-6 [&_svg]:size-5"
        >
          <RepositoryIcon
            repository={project.repositories.length === 1 ? project.repositories[0] : undefined}
          />
        </span>
      }
      actions={
        <>
          <CreateThreadDrawer
            projectId={project.id}
            trigger={
              <Button type="button" size="sm">
                New thread
              </Button>
            }
          />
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
        </>
      }
    >
      <SettingsSection
        title="Repositories"
        description="Local checkouts in this project. Their files stay where they are."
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
                      <span className="block font-mono break-all">{repository.repositoryPath}</span>
                      {repository.remoteUrl && (
                        <span className="mt-0.5 block break-all">
                          {repository.provider ? providerNames[repository.provider] : "Git"}
                          {repository.owner ? ` · ${repository.owner}` : ""} ·{" "}
                          {repository.remoteUrl}
                        </span>
                      )}
                    </>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
