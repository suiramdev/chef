import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconBack } from "@pixilui/icons/react/back";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconUndo } from "@pixilui/icons/react/undo";
import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { SettingsPage, SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

const back = (
  <Button
    variant="ghost"
    size="sm"
    render={<Link to="/settings/projects" aria-label="Back to projects" />}
    className="text-muted-foreground"
  >
    <IconBack aria-hidden="true" />
    Projects
  </Button>
);

export function ProjectNotFound() {
  return (
    <SettingsPage back={back} title="Project not found">
      <p role="alert" className="text-body text-muted-foreground">
        This project isn’t available. Find your projects in the list.
      </p>
    </SettingsPage>
  );
}

export function EditProjectButton(props: ComponentProps<typeof Button>) {
  return (
    <Button type="button" variant="outline" size="sm" {...props}>
      <IconEdit aria-hidden="true" />
      Edit project
    </Button>
  );
}

export function AddRepositoryButton(props: ComponentProps<typeof Button>) {
  return (
    <Button type="button" variant="ghost" size="sm" {...props}>
      <IconAdd aria-hidden="true" />
      Add repository
    </Button>
  );
}

export function NewMissionLink({ projectId }: { projectId: string }) {
  return (
    <Button size="sm" render={<Link to="/" search={{ projectId }} />}>
      New mission
    </Button>
  );
}

export function RepositoryRow({
  icon,
  name,
  path,
  remoteUrl,
  remote,
  children,
}: {
  icon: ReactNode;
  name: string;
  path: string;
  remoteUrl: string | null;
  remote: string;
  children: ReactNode;
}) {
  return (
    <li>
      <SettingsRow
        icon={icon}
        title={name}
        description={
          <>
            <WithTooltip label={<span className="break-all">{path}</span>}>
              <span className="block truncate">{path}</span>
            </WithTooltip>
            {remoteUrl && (
              <WithTooltip label={<span className="break-all">{remoteUrl}</span>}>
                <span className="block truncate">{remote}</span>
              </WithTooltip>
            )}
          </>
        }
      >
        <div className="flex shrink-0 items-center gap-1">{children}</div>
      </SettingsRow>
    </li>
  );
}

export function ProjectSettingsView({
  name,
  archived,
  summary,
  icon,
  newMission,
  editProject,
  addRepository,
  menu,
  onRestore,
  worktrees,
  children,
}: {
  name: string;
  archived: boolean;
  summary: string;
  icon: ReactNode;
  newMission: ReactNode;
  editProject: ReactNode;
  addRepository: ReactNode;
  menu: ReactNode;
  onRestore(): void;
  worktrees?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <SettingsPage
      back={back}
      eyebrow={archived ? "Archive" : "Projects"}
      title={
        archived ? (
          <span className="flex flex-wrap items-center gap-2">
            {name}
            <Badge variant="secondary">Archived</Badge>
          </span>
        ) : (
          name
        )
      }
      description={summary}
      icon={
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-control border bg-muted/40 [&_img]:size-6 [&_svg]:size-5"
        >
          {icon}
        </span>
      }
      actions={
        <>
          {archived ? (
            <Button size="sm" onClick={onRestore}>
              <IconUndo aria-hidden="true" />
              Restore
            </Button>
          ) : (
            newMission
          )}
          {editProject}
          {menu}
        </>
      }
    >
      <SettingsSection
        title="Repositories"
        description="Local checkouts in this project. New worktrees start from each one’s base branch, and pull requests target it."
        action={addRepository}
      >
        {children ? (
          <SettingsCard render={<ul aria-label="Project repositories" />}>{children}</SettingsCard>
        ) : (
          <SettingsCard>
            <SettingsRow
              icon={<IconKnowledge />}
              title="No repositories yet"
              description="Add an existing local repository or clone one from Git."
            />
          </SettingsCard>
        )}
      </SettingsSection>
      {children && worktrees && (
        <SettingsSection
          title="New worktrees"
          description="Chef prepares each worktree it creates for a mission, before the agent starts."
        >
          <div className="flex flex-col gap-4">{worktrees}</div>
        </SettingsSection>
      )}
    </SettingsPage>
  );
}
