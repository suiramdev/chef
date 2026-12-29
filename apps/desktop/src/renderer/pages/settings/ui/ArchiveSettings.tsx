import { useDesktopState } from "../../../shared/api";
import { ArchivedMissionsSection } from "./ArchivedMissions";
import { ArchiveSettingsView } from "./ArchiveSettingsView";
import { ProjectList } from "./ProjectsSettings";

export function ArchiveSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const archivedProjects = view.snapshot.projects.filter((project) => project.archivedAt !== null);

  return (
    <ArchiveSettingsView
      missions={<ArchivedMissionsSection />}
      projects={
        archivedProjects.length > 0 && (
          <ProjectList
            label="Archived projects"
            projects={archivedProjects}
            missions={view.snapshot.missions}
          />
        )
      }
    />
  );
}
