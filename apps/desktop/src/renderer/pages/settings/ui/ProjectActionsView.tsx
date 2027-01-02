import { plural } from "@chef/client-runtime/plural";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Field, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMore } from "@pixilui/icons/react/more";
import { IconUndo } from "@pixilui/icons/react/undo";
import { useId, useState } from "react";

export function ProjectMenuView({
  name,
  archived,
  onRestore,
  onArchive,
  onDelete,
}: {
  name: string;
  archived: boolean;
  onRestore(): void;
  onArchive(): void;
  onDelete(): void;
}) {
  return (
    <DropdownMenu>
      <WithTooltip label={`More actions for ${name}`}>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={`More actions for ${name}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
      </WithTooltip>
      <DropdownMenuContent align="end" className="w-48">
        {archived ? (
          <DropdownMenuItem onClick={onRestore}>
            <IconUndo aria-hidden="true" />
            Restore project
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={onArchive}>
            <IconArchive aria-hidden="true" />
            Archive project
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          <IconDelete aria-hidden="true" />
          Delete project…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ArchiveProjectDialogView({
  name,
  open,
  pending,
  onOpenChange,
  onArchive,
}: {
  name: string;
  open: boolean;
  pending: boolean;
  onOpenChange(open: boolean): void;
  onArchive(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconArchive />
          </AlertDialogMedia>
          <AlertDialogTitle>Archive “{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The project and its missions will be hidden from the sidebar and from new missions.
            Nothing is deleted, and running agents keep working. Restore it anytime from Settings →
            Projects.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" loading={pending} onClick={() => onArchive()}>
            Archive
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DeleteProjectDialogView({
  name,
  open,
  missions,
  worktrees,
  running,
  pending,
  error,
  onOpenChange,
  onDelete,
}: {
  name: string;
  open: boolean;
  missions: number;
  worktrees: number;
  running: boolean;
  pending: boolean;
  error: string | undefined;
  onOpenChange(open: boolean): void;
  onDelete(): void;
}) {
  const inputId = useId();
  const [confirmation, setConfirmation] = useState("");
  const confirmed = confirmation.trim() === name;

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();

            if (confirmed && !pending && !running) onDelete();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogMedia>
              <IconDelete />
            </AlertDialogMedia>
            <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {missions === 0
                ? "This removes the project from Chef."
                : `This removes the project and ${plural(missions, "mission")} from Chef, including their conversations.`}{" "}
              {worktrees > 0 &&
                `Chef also deletes the ${plural(worktrees, "worktree")} it created for them, with any uncommitted changes. `}
              Branches and your repository checkouts stay on disk. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Field>
            <FieldLabel htmlFor={inputId}>Type “{name}” to confirm</FieldLabel>
            <Input
              id={inputId}
              value={confirmation}
              autoComplete="off"
              spellCheck={false}
              disabled={pending}
              aria-invalid={error !== undefined || undefined}
              aria-describedby={error || running ? `${inputId}-error` : undefined}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </Field>
          {(error || running) && (
            <p id={`${inputId}-error`} role="alert" className="text-body text-destructive">
              {error ??
                "An agent or terminal is still running in this project. Stop it, then delete the project."}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button
              type="submit"
              variant="destructive"
              disabled={!confirmed || running}
              loading={pending}
            >
              Delete project
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
