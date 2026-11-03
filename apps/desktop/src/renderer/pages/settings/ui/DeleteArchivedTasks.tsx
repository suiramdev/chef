import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { Task } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, useBusyTaskIds, userMessage } from "../../../shared/api";
import { plural } from "../../../shared/lib/plural";

export function DeleteArchivedTasks({
  tasks,
  pending,
  onPendingChange,
  onDeleted,
}: {
  tasks: ReadonlyArray<Task>;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger
        render={<Button type="button" variant="destructive" size="sm" disabled={pending} />}
      >
        Delete
      </AlertDialogTrigger>
      <AlertDialogContent>
        <DeleteForm
          tasks={tasks}
          pending={pending}
          onPendingChange={onPendingChange}
          onDone={() => {
            setOpen(false);
            onDeleted();
          }}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DeleteForm({
  tasks,
  pending,
  onPendingChange,
  onDone,
}: {
  tasks: ReadonlyArray<Task>;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onDone: () => void;
}) {
  const busy = useBusyTaskIds();
  const [error, setError] = useState<string>();
  const deletable = tasks.filter((task) => !busy.has(task.id));
  const running = tasks.length - deletable.length;
  const count = deletable.length;
  const worktrees = deletable.reduce(
    (total, task) => total + (task.mode === "worktree" ? task.workspaces.length : 0),
    0,
  );

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const [first, ...rest] = deletable.map((task) => task.id);

    if (first === undefined || pending) return;
    onPendingChange(true);
    setError(undefined);

    try {
      await desktop.request({ type: "delete-archived-tasks", taskIds: [first, ...rest] });
    } catch (failure) {
      setError(userMessage(failure));

      return;
    } finally {
      onPendingChange(false);
    }

    onDone();
    toast.success(`${plural(count, "archived task")} deleted`);
  }

  const description =
    count === 0
      ? `The selected ${tasks.length === 1 ? "task is" : "tasks are"} still running. Stop ${
          tasks.length === 1 ? "it" : "them"
        } first.`
      : `Deletes ${plural(count, "task")} and their threads${
          worktrees > 0 ? `, plus uncommitted changes in ${plural(worktrees, "worktree")}` : ""
        }. Branches and your repository checkouts stay on disk. This can’t be undone.${
          running > 0 ? ` ${plural(running, "running task")} will be kept.` : ""
        }`;

  return (
    <form className="contents" onSubmit={(event) => void remove(event)}>
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconTrashCan />
        </AlertDialogMedia>
        <AlertDialogTitle>Delete {plural(tasks.length, "archived task")}?</AlertDialogTitle>
        <AlertDialogDescription aria-live="polite">{description}</AlertDialogDescription>
      </AlertDialogHeader>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <Button type="submit" variant="destructive" disabled={count === 0 || pending}>
          {pending && <Spinner aria-hidden />}
          {count === 0 ? "Delete" : `Delete ${plural(count, "task")}`}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
