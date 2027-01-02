import { Button } from "@chef/ui/components/button";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconFolders } from "@pixilui/icons/react/folders";
import type { FormEvent, ReactNode } from "react";

import { SettingsCard, SettingsRow } from "../../../shared/ui/settings-card";
import { PreviewRowView } from "./SetupPreviewView";

export function PreviewProjectView({ name }: { name: string }) {
  return <PreviewRowView icon={<IconFolders />} label={name} pending />;
}

export function AddedProjectView({
  icon,
  name,
  repositories,
}: {
  icon: ReactNode;
  name: string;
  repositories: string;
}) {
  return <SettingsRow icon={icon} title={name} description={repositories || "No repositories"} />;
}

export function AddedProjectsView({ children, onAdd }: { children: ReactNode; onAdd(): void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <SettingsCard className="w-full">{children}</SettingsCard>
      <Button type="button" variant="ghost" size="sm" onClick={onAdd}>
        <IconAdd aria-hidden="true" />
        Add another project
      </Button>
    </div>
  );
}

export function ProjectFormView({
  id,
  busy,
  error,
  progress,
  children,
  onSubmit,
}: {
  id: string;
  busy: boolean;
  error?: string;
  progress?: string;
  children: ReactNode;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
}) {
  return (
    <form id={id} aria-label="New project" onSubmit={onSubmit} className="flex flex-col gap-4">
      {error && (
        <p id="project-error" role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
        {children}
      </fieldset>
      <p role="status" className="text-caption text-muted-foreground empty:hidden">
        {busy && progress}
      </p>
    </form>
  );
}
