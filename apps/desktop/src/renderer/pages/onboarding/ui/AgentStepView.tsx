import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { FieldGroup } from "@chef/ui/components/field";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconStore } from "@pixilui/icons/react/store";
import type { FormEvent, ReactNode } from "react";

import { SettingsCard, SettingsRow } from "../../../shared/ui/settings-card";
import { SetupHintView } from "./SetupPageView";

export function RecruiterView({
  avatar,
  name,
  error,
}: {
  avatar: ReactNode;
  name: string;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <SettingsCard>
        <div className="flex items-center gap-4 p-4">
          {avatar}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-subtitle weight-semibold">{name}</h2>
              <Badge variant="secondary">Recommended</Badge>
            </div>
            <p className="text-body text-pretty text-muted-foreground">
              Builds agents for you. Name a job you’d like to stop doing, answer a few questions,
              and the new agent joins your team.
            </p>
          </div>
        </div>
      </SettingsCard>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <SetupHintView icon={<IconStore aria-hidden="true" />}>
        {name} comes from the Marketplace with the skills it needs. You can remove it at any time.
      </SetupHintView>
    </div>
  );
}

export function RecruiterLoadingView() {
  return (
    <div role="group" aria-busy="true" aria-label="Loading Recruiter">
      <SettingsCard>
        <div className="flex items-center gap-4 p-4">
          <Skeleton className="size-24" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      </SettingsCard>
    </div>
  );
}

export function OwnAgentView({ disabled, onCreate }: { disabled: boolean; onCreate(): void }) {
  return (
    <SettingsCard>
      <SettingsRow
        icon={<IconEdit />}
        title="Create an agent yourself"
        description="Choose its name, look and job in one short form."
      >
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onCreate}>
          Create
        </Button>
      </SettingsRow>
    </SettingsCard>
  );
}

export function AddedAgentView({
  avatar,
  name,
  title,
}: {
  avatar: ReactNode;
  name: string;
  title: string;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      {avatar}
      <div className="min-w-0">
        <p className="truncate text-body weight-semibold">{name}</p>
        <p className="truncate text-caption text-muted-foreground">{title}</p>
      </div>
    </div>
  );
}

export function AddedAgentsView({ children, onAdd }: { children: ReactNode; onAdd(): void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <SettingsCard className="w-full">{children}</SettingsCard>
      <Button type="button" variant="ghost" size="sm" onClick={onAdd}>
        <IconAdd aria-hidden="true" />
        Create another agent
      </Button>
    </div>
  );
}

export function AgentFormView({
  id,
  avatar,
  randomize,
  model,
  error,
  children,
  onSubmit,
}: {
  id: string;
  avatar: ReactNode;
  randomize: ReactNode;
  model: ReactNode;
  error?: string;
  children: ReactNode;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
}) {
  return (
    <form id={id} aria-label="New agent" onSubmit={onSubmit} className="flex flex-col gap-5">
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-4">
        {avatar}
        {randomize}
      </div>
      <FieldGroup>{children}</FieldGroup>
      <SettingsCard>{model}</SettingsCard>
    </form>
  );
}
