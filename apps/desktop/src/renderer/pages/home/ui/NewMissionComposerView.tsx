import type { ApprovalMode } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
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
import { WithTooltip } from "@chef/ui/components/tooltip";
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
      items={[{ value, label: value === null ? "without a project" : name }]}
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
        <SelectValue placeholder="without a project" />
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

const approvalNotes: Record<ApprovalMode, { label: string; meaning: string }> = {
  ask: { label: "Ask", meaning: "agents wait for your approval before they act" },
  auto: { label: "Auto", meaning: "agents act without asking, except for risky actions" },
  yolo: { label: "YOLO", meaning: "agents never ask, even for dangerous commands" },
};

export function ProjectApprovals({ mode }: { mode: ApprovalMode }) {
  const { label, meaning } = approvalNotes[mode];

  return (
    <WithTooltip label={`Set by this project: ${meaning}.`}>
      <Badge variant="secondary" tabIndex={0}>{`Approvals: ${label}`}</Badge>
    </WithTooltip>
  );
}

export function StartingMission() {
  return (
    <span role="status" className="text-caption">
      <LoadingText>Starting mission…</LoadingText>
    </span>
  );
}

export function WorkspaceTray({ children }: { children: ReactNode }) {
  return (
    <div className="mx-6 rounded-b-container border border-t-0 border-border bg-muted px-2 py-1">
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
  return <p className="text-body text-muted-foreground">{children}</p>;
}

export function ProviderProblem({
  id,
  message,
  refreshing,
  local,
  onRefresh,
  onConnect,
}: {
  id: string;
  message: string;
  refreshing: boolean;
  local: boolean;
  onRefresh(): void;
  onConnect?(): void;
}) {
  if (onConnect)
    return (
      <Alert id={id} variant="warning">
        <AlertTitle>Connect a provider to start</AlertTitle>
        <AlertDescription>
          <p>Your first mission needs a model. What you wrote stays here while you connect one.</p>
          <Button type="button" size="sm" variant="outline" onClick={onConnect}>
            Connect a provider
          </Button>
        </AlertDescription>
      </Alert>
    );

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
      <h1 className="mb-6 text-center text-display weight-bold text-balance text-shadow-sm text-shadow-background">
        {headline} {server && <>on {server} </>}
        {inProject ? "in " : ""}
        {project}?
      </h1>
      {composer}
      {children}
      <div className="mt-3 flex flex-col gap-3">{notes}</div>
    </section>
  );
}
