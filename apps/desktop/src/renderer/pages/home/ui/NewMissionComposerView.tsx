import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectValue,
} from "@chef/ui/components/select";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconFolderAdd } from "@pixilui/icons/react/folder-add";
import { Link } from "@tanstack/react-router";
import type { ReactNode, Ref } from "react";

const addProjectItem = "add-project";

export function ProjectOption({ value, name }: { value: string; name: string }) {
  return <SelectItem value={value}>{name}</SelectItem>;
}

export function ProjectSelectView({
  ref,
  value,
  name,
  disabled,
  errorId,
  addable,
  addDisabled,
  onValueChange,
  onAdd,
  children,
}: {
  ref?: Ref<HTMLButtonElement>;
  value: string | null;
  name: string | undefined;
  disabled: boolean;
  errorId: string | undefined;
  addable: boolean;
  addDisabled: boolean;
  onValueChange(value: string | null): void;
  onAdd(): void;
  children?: ReactNode;
}) {
  return (
    <Select
      items={[{ value, label: value === null ? "No project" : name }]}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== addProjectItem) return onValueChange(next);
        onAdd();
      }}
    >
      <InlineSelectTrigger
        ref={ref}
        aria-label="Project"
        aria-invalid={errorId !== undefined}
        aria-describedby={errorId}
      >
        <SelectValue placeholder="outside a Project" />
      </InlineSelectTrigger>
      <SelectContent align="center" alignItemWithTrigger={false} sideOffset={8}>
        <SelectItem value={null}>No project</SelectItem>
        {children}
        {addable && (
          <>
            <SelectSeparator />
            <SelectItem value={addProjectItem} disabled={addDisabled}>
              <IconFolderAdd aria-hidden="true" />
              Add a project
            </SelectItem>
          </>
        )}
      </SelectContent>
    </Select>
  );
}

export function StartingMission() {
  return (
    <span role="status" className="text-xs">
      <LoadingText>Starting mission…</LoadingText>
    </span>
  );
}

export function WorkspaceTray({ children }: { children: ReactNode }) {
  return (
    <div className="mx-6 rounded-b-2xl border border-t-0 border-border/80 bg-muted/40 px-2 py-1 dark:border-border dark:bg-input/10">
      {children}
    </div>
  );
}

export function ProjectProblem({ id, message }: { id: string; message: string }) {
  return (
    <Alert id={id} variant="destructive">
      <AlertTitle>Choose a Project</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export function NewMissionNote({ children }: { children: string }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export function ProviderProblem({
  id,
  message,
  refreshing,
  local,
  onRefresh,
}: {
  id: string;
  message: string;
  refreshing: boolean;
  local: boolean;
  onRefresh(): void;
}) {
  return (
    <Alert id={id}>
      <AlertTitle>Provider needs attention</AlertTitle>
      <AlertDescription>
        <p>{message}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={onRefresh}
          >
            Refresh providers
          </Button>
          {local && (
            <Button variant="outline" size="sm" render={<Link to="/settings/models" />}>
              Open Model settings
            </Button>
          )}
        </div>
      </AlertDescription>
    </Alert>
  );
}

export function NewMissionComposerView({
  headline,
  server,
  inProject,
  project,
  composer,
  notes,
  children,
}: {
  headline: string;
  server?: ReactNode;
  inProject: boolean;
  project: ReactNode;
  composer: ReactNode;
  notes?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-label="New mission" className="relative mx-auto w-full max-w-3xl px-6 pt-52 pb-6">
      <h1 className="mb-6 text-center text-3xl font-semibold tracking-tight text-balance text-shadow-sm text-shadow-background">
        {headline} {server && <>on {server} </>}
        {inProject ? "in " : ""}
        {project} ?
      </h1>
      {composer}
      {children}
      <div className="mt-3 space-y-3">{notes}</div>
    </section>
  );
}
