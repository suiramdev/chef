import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { Project } from "@chef/domain";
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
import { Spinner } from "@chef/ui/components/spinner";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";

export async function setProjectArchived(project: Project, archived: boolean): Promise<void> {
  try {
    await desktop.request({ type: "set-project-archived", projectId: project.id, archived });
  } catch (failure) {
    toast.error(userMessage(failure));

    return;
  }

  if (!archived) {
    toast.success(`${project.name} restored`);

    return;
  }

  toast.success(`${project.name} archived`, {
    action: {
      label: "Undo",
      onClick: () => {
        desktop
          .request({ type: "set-project-archived", projectId: project.id, archived: false })
          .catch((failure: Error) => toast.error(userMessage(failure)));
      },
    },
  });
}

export function ProjectMenu({ project }: { project: Project }) {
  const [dialog, setDialog] = useState<"archive" | "delete" | null>(null);
  const archived = project.archivedAt !== null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={`More actions for ${project.name}`}
            />
          }
        >
          <IconDotGrid1x3Horizontal aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {archived ? (
            <DropdownMenuItem onClick={() => void setProjectArchived(project, false)}>
              <IconArrowRotateCounterClockwise aria-hidden="true" />
              Restore project
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setDialog("archive")}>
              <IconArchive aria-hidden="true" />
              Archive project
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setDialog("delete")}>
            <IconTrashCan aria-hidden="true" />
            Delete project…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ArchiveProjectDialog
        project={project}
        open={dialog === "archive"}
        onOpenChange={(open) => setDialog(open ? "archive" : null)}
      />
      <DeleteProjectDialog
        key={dialog === "delete" ? "open" : "closed"}
        project={project}
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
      />
    </>
  );
}

function ArchiveProjectDialog({
  project,
  open,
  onOpenChange,
}: {
  project: Project;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const [pending, setPending] = useState(false);

  async function archive() {
    setPending(true);
    await setProjectArchived(project, true);
    setPending(false);
    onOpenChange(false);
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconArchive />
          </AlertDialogMedia>
          <AlertDialogTitle>Archive “{project.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The project and its threads will be hidden from the sidebar and from new threads.
            Nothing is deleted, and running agents keep working. Restore it anytime from Settings →
            Projects.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" disabled={pending} onClick={() => void archive()}>
            {pending && <Spinner aria-hidden />}Archive
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DeleteProjectDialog({
  project,
  open,
  onOpenChange,
}: {
  project: Project;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const inputId = useId();
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  if (view.status !== "ready") return null;
  const threads = view.snapshot.threads.filter((thread) => thread.projectId === project.id);
  const threadIds = new Set(threads.map((thread) => thread.id));
  const worktrees = threads.reduce(
    (count, thread) => count + (thread.mode === "worktree" ? thread.workspaces.length : 0),
    0,
  );

  const running =
    view.snapshot.activity.some((entry) => threadIds.has(entry.threadId)) ||
    view.snapshot.sessions.some(
      (session) =>
        session.kind === "terminal" &&
        session.status === "running" &&
        threadIds.has(session.threadId),
    );

  const confirmed = confirmation.trim() === project.name;

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!confirmed || pending || running) return;
    setPending(true);
    setError(undefined);

    try {
      await desktop.request({ type: "delete-project", projectId: project.id });
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);

      return;
    }

    onOpenChange(false);
    toast.success(`${project.name} deleted`);
    await navigate({ to: "/settings/projects" });
  }

  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <form className="contents" onSubmit={(event) => void remove(event)}>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <IconTrashCan />
            </AlertDialogMedia>
            <AlertDialogTitle>Delete “{project.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {threads.length === 0
                ? "This removes the project from Chef."
                : `This removes the project and ${plural(threads.length, "thread")} from Chef, including their conversations.`}{" "}
              {worktrees > 0 &&
                `Chef also deletes the ${plural(worktrees, "worktree")} it created for them, with any uncommitted changes. `}
              Branches and your repository checkouts stay on disk. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Field>
            <FieldLabel htmlFor={inputId}>Type “{project.name}” to confirm</FieldLabel>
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
            <p id={`${inputId}-error`} role="alert" className="text-sm text-destructive">
              {error ??
                "An agent or terminal is still running in this project. Stop it, then delete the project."}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={!confirmed || pending || running}>
              {pending && <Spinner aria-hidden />}Delete project
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
