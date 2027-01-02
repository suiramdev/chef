import { plural } from "@chef/client-runtime/plural";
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
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconFolders } from "@pixilui/icons/react/folders";
import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  SettingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

export function NewProjectButton(props: ComponentProps<typeof Button>) {
  return (
    <Button type="button" size="sm" {...props}>
      <IconAdd aria-hidden="true" />
      New project
    </Button>
  );
}

export function NoProjects({ newProject }: { newProject: ReactNode }) {
  return (
    <div className="rounded-control border border-dashed">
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
  );
}

export function ArchivedProjectsLink({ count }: { count: number }) {
  return (
    <SettingsCard>
      <Link to="/settings/archive" className={settingsLinkRow}>
        <SettingsRow
          icon={<IconArchive />}
          title={plural(count, "archived project")}
          description="Hidden from the sidebar. Restore or delete them from the Archive."
        >
          <SettingsRowChevron />
        </SettingsRow>
      </Link>
    </SettingsCard>
  );
}

export function FoundProjects({
  searchable,
  query,
  onQueryChange,
  children,
}: {
  searchable: boolean;
  query: string;
  onQueryChange(query: string): void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      {searchable && (
        <Input
          type="search"
          aria-label="Search projects"
          placeholder="Search projects"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          className="max-w-xs"
        />
      )}
      {children || (
        <p role="status" className="px-1 py-4 text-body text-muted-foreground">
          No projects match “{query.trim()}”.
        </p>
      )}
    </div>
  );
}

export function ProjectsSettingsView({
  newProject,
  children,
}: {
  newProject?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      eyebrow="Workspace"
      title="Projects"
      description="Group the repositories behind each product. Add local checkouts or clone them from Git."
      actions={newProject}
    >
      {children}
    </SettingsPage>
  );
}

export function ProjectListView({ label, children }: { label: string; children: ReactNode }) {
  return <SettingsCard render={<ul aria-label={label} />}>{children}</SettingsCard>;
}

export function ProjectRow({
  projectId,
  name,
  summary,
  icon,
}: {
  projectId: string;
  name: string;
  summary: string;
  icon: ReactNode;
}) {
  const summaryId = `project-${projectId}-summary`;

  return (
    <li>
      <Link
        to="/settings/projects/$projectId"
        params={{ projectId }}
        aria-label={name}
        aria-describedby={summaryId}
        className={settingsLinkRow}
      >
        <SettingsRow icon={icon} title={name} description={<span id={summaryId}>{summary}</span>}>
          <SettingsRowChevron />
        </SettingsRow>
      </Link>
    </li>
  );
}
