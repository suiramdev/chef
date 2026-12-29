import type { ReactNode } from "react";

import { SettingsPage, SettingsSection } from "./SettingsLayout";

export function ArchiveSettingsView({
  missions,
  projects,
}: {
  missions: ReactNode;
  projects?: ReactNode;
}) {
  return (
    <SettingsPage
      eyebrow="Workspace"
      title="Archive"
      description="Archived missions are read-only and stay under Archived in the sidebar. Archived projects are hidden from it until you restore them."
    >
      {missions}
      {projects && (
        <SettingsSection
          title="Projects"
          description="Open an archived project to restore it or delete it for good."
        >
          {projects}
        </SettingsSection>
      )}
    </SettingsPage>
  );
}
