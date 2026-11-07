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
import { Checkbox } from "@chef/ui/components/checkbox";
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
import { plural } from "../../../shared/lib/plural";
import { useArchiveConfirmation } from "../../../shared/model";

export async function setProjectArchived(project: Project, archived: boolean): Promise<boolean> {
  try {
    await desktop.request({ type: "set-project-archived", projectId: project.id, archived });
  } catch (failure) {
    toast.error(userMessage(failure));

    return false;
  }

  if (!archived) {
    toast.success(`${project.name} restored`);

    return true;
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

  return true;
}

export function ProjectMenu({ project }: { project: Project }) {
  const [dialog, setDialog] = useState<"archive" | "delete" | null>(null);
  const { enabled: confirmArchive } = useArchiveConfirmation("project");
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
            <DropdownMenuItem
              onClick={() =>
                confirmArchive ? setDialog("archive") : void setProjectArchived(project, true)
              }
            >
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
  const { setEnabled } = useArchiveConfirmation("project");
  const checkboxId = useId();
  const [pending, setPending] = useState(false);
  const [dontAsk, setDontAsk] = useState(false);

  async function archive() {
    setPending(true);
    const done = await setProjectArchived(project, true);
    setPending(false);

    if (!done) return;
    if (dontAsk) setEnabled(false);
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
            The project and its missions will be hidden from the sidebar and from new missions.
            Nothing is deleted, and running agents keep working. Restore it anytime from Settings →
            Projects.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="sm:items-center sm:justify-between">
          <label htmlFor={checkboxId} className="flex items-center gap-2 text-sm">
            <Checkbox
              id={checkboxId}
              checked={dontAsk}
              disabled={pending}
              onCheckedChange={setDontAsk}
            />
            Don’t ask again
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={pending} onClick={() => void archive()}>
              {pending && <Spinner aria-hidden />}Archive
            </Button>
          </div>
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
  const missions = view.snapshot.missions.filter((mission) => mission.projectId === project.id);
  const missionIds = new Set(missions.map((mission) => mission.id));
  const worktrees = missions.reduce(
    (count, mission) => count + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );

  const running =
    view.snapshot.activity.some((entry) => missionIds.has(entry.missionId)) ||
    view.snapshot.sessions.some(
      (session) =>
        session.kind === "terminal" &&
        session.status === "running" &&
        missionIds.has(session.missionId),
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
              {missions.length === 0
                ? "This removes the project from Chef."
                : `This removes the project and ${plural(missions.length, "mission")} from Chef, including their threads.`}{" "}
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
