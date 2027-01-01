import { useEffect } from "react";
import { toast } from "sonner";

import { ProjectIcon } from "../../../entities/project";
import { RepositoryIcon } from "../../../entities/repository";
import { ProjectDrawer } from "../../../features/manage-project";
import { desktop, useDesktopState } from "../../../shared/api";
import { remoteLabel, repositorySummary } from "../lib/repositories";
import { BaseBranchSetting } from "./BaseBranchSetting";
import { NewMissionSettings } from "./NewMissionSettings";
import { ProjectMenu, setProjectArchived } from "./ProjectActions";
import {
  AddRepositoryButton,
  EditProjectButton,
  NewMissionLink,
  ProjectNotFound,
  ProjectSettingsView,
  RepositoryRow,
} from "./ProjectSettingsView";
import { RelocateRepositoryDialog } from "./RelocateRepositoryDialog";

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

  if (!project) return <ProjectNotFound />;

  return (
    <ProjectSettingsView
      name={project.name}
      archived={project.archivedAt !== null}
      summary={repositorySummary(project)}
      icon={
        <ProjectIcon project={project}>
          <RepositoryIcon
            repository={project.repositories.length === 1 ? project.repositories[0] : undefined}
          />
        </ProjectIcon>
      }
      newMission={<NewMissionLink projectId={project.id} />}
      editProject={
        <ProjectDrawer key={project.id} project={project} trigger={<EditProjectButton />} />
      }
      addRepository={
        <ProjectDrawer
          key={`${project.id}-attach`}
          project={project}
          trigger={<AddRepositoryButton />}
        />
      }
      menu={<ProjectMenu project={project} />}
      onRestore={() => void setProjectArchived(project, false)}
      missionDefaults={
        <NewMissionSettings
          key={project.id}
          project={project}
          threadSettings={view.snapshot.threadSettings}
        />
      }
    >
      {project.repositories.length > 0 &&
        project.repositories.map((repository) => (
          <RepositoryRow
            key={repository.id}
            icon={<RepositoryIcon repository={repository} />}
            name={repository.name}
            path={repository.repositoryPath}
            remoteUrl={repository.remoteUrl}
            remote={
              repository.remoteUrl
                ? `${repository.provider ? `${providerNames[repository.provider]} · ` : ""}${remoteLabel(repository.remoteUrl)}`
                : ""
            }
          >
            <BaseBranchSetting projectId={project.id} repository={repository} />
            <RelocateRepositoryDialog project={project} repository={repository} />
          </RepositoryRow>
        ))}
    </ProjectSettingsView>
  );
}
