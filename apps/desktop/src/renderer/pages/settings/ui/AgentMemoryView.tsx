import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Textarea } from "@chef/ui/components/textarea";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconDelete } from "@pixilui/icons/react/delete";
import { useId, type ReactNode } from "react";

import { SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

export function MemoryLoading() {
  return (
    <SettingsCard aria-busy="true" aria-label="Loading memory" className="p-4">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-3 h-4 w-56" />
    </SettingsCard>
  );
}

export function MemoryError({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn’t load memory</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <AlertAction>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}

export function NoMemory({ agentName }: { agentName: string }) {
  return (
    <p className="text-body text-muted-foreground">
      No memory yet. When you tell {agentName} something worth remembering in its chat, it saves it
      here.
    </p>
  );
}

export function MemoryList({ agentName, children }: { agentName: string; children: ReactNode }) {
  return (
    <SettingsCard render={<ul aria-label={`${agentName}’s memory`} />}>{children}</SettingsCard>
  );
}

export function MemoryRow({
  title,
  name,
  updated,
  editable,
  onEdit,
  onDelete,
}: {
  title: string;
  name: string;
  updated: string;
  editable: boolean;
  onEdit(): void;
  onDelete(): void;
}) {
  return (
    <li>
      <SettingsRow icon={<IconAiBrain />} title={title} description={`${name} · ${updated}`}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!editable}
          aria-label={`Edit ${name}`}
          onClick={onEdit}
        >
          Edit
        </Button>
        <WithTooltip label={`Delete ${name}`}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${name}`}
            onClick={onDelete}
          >
            <IconDelete aria-hidden="true" />
          </Button>
        </WithTooltip>
      </SettingsRow>
    </li>
  );
}

export function MemoryDialog({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose(): void;
  children?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">{children}</DialogContent>
    </Dialog>
  );
}

export function DeleteMemoryDialog({
  open,
  agentName,
  title,
  onClose,
  onDelete,
}: {
  open: boolean;
  agentName: string;
  title: string | null;
  onClose(): void;
  onDelete(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete this memory?</AlertDialogTitle>
          <AlertDialogDescription>
            {agentName} forgets {title ? `“${title}”` : "it"}. You can’t undo this.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" onClick={onDelete}>
            Delete memory
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function MemoryFormView({
  name,
  content,
  pending,
  problem,
  onContentChange,
  onSubmit,
}: {
  name: string;
  content: string;
  pending: boolean;
  problem: string | undefined;
  onContentChange(content: string): void;
  onSubmit(): void;
}) {
  const id = useId();

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();

        if (!pending) onSubmit();
      }}
      className="flex flex-col gap-4"
    >
      <DialogHeader>
        <DialogTitle>Edit memory</DialogTitle>
        <DialogDescription>{name}</DialogDescription>
      </DialogHeader>
      <Field data-invalid={problem ? true : undefined}>
        <FieldLabel htmlFor={`${id}-content`}>Content</FieldLabel>
        <Textarea
          id={`${id}-content`}
          value={content}
          rows={10}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => onContentChange(event.target.value)}
        />
        {problem && <FieldError>{problem}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="submit" loading={pending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AgentMemoryView({
  agentName,
  onRefresh,
  dialogs,
  children,
}: {
  agentName: string;
  onRefresh?(): void;
  dialogs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsSection
      title="Memory"
      description={`Facts ${agentName} saved from your conversations, one file each. Chef gives ${agentName} their names in its chat and in the missions it owns.`}
      action={
        onRefresh && (
          <Button type="button" variant="ghost" size="sm" onClick={onRefresh}>
            Refresh
          </Button>
        )
      }
    >
      {children}
      {dialogs}
    </SettingsSection>
  );
}
