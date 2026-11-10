import { useDesktopState } from "../../../shared/api";
import { ArchivedMissionsSection } from "./ArchivedMissions";
import { ProjectList } from "./ProjectsSettings";
import { SettingsPage, SettingsSection } from "./SettingsLayout";

export function ArchiveSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const archivedProjects = view.snapshot.projects.filter((project) => project.archivedAt !== null);

  return (
    <SettingsPage
      eyebrow="Workspace"
      title="Archive"
      description="Missions and projects you archived stay hidden from the sidebar until you restore or delete them."
    >
      <ArchivedMissionsSection />
      {archivedProjects.length > 0 && (
        <SettingsSection
          title="Projects"
          description="Open an archived project to restore it or delete it for good."
        >
          <ProjectList
            label="Archived projects"
            projects={archivedProjects}
            missions={view.snapshot.missions}
          />
        </SettingsSection>
      )}
    </SettingsPage>
  );
}
