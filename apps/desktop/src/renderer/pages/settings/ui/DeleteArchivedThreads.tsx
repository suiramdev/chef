import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { Thread } from "@chef/domain";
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

import { desktop, userMessage } from "../../../shared/api";
import { plural, useBusyThreadIds } from "./archived-threads";

export function DeleteArchivedThreads({
  threads,
  disabled,
  pending,
  onPendingChange,
  onDeleted,
}: {
  threads: ReadonlyArray<Thread>;
  disabled: boolean;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger
        render={<Button type="button" variant="destructive" size="sm" disabled={disabled} />}
      >
        Delete
      </AlertDialogTrigger>
      <AlertDialogContent>
        <DeleteForm
          threads={threads}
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
  threads,
  pending,
  onPendingChange,
  onDone,
}: {
  threads: ReadonlyArray<Thread>;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onDone: () => void;
}) {
  const busy = useBusyThreadIds();
  const [error, setError] = useState<string>();
  const deletable = threads.filter((thread) => !busy.has(thread.id));
  const running = threads.length - deletable.length;
  const count = deletable.length;
  const worktrees = deletable.reduce(
    (total, thread) => total + (thread.mode === "worktree" ? thread.workspaces.length : 0),
    0,
  );

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const [first, ...rest] = deletable.map((thread) => thread.id);

    if (first === undefined || pending) return;
    onPendingChange(true);
    setError(undefined);

    try {
      await desktop.request({ type: "delete-archived-threads", threadIds: [first, ...rest] });
    } catch (failure) {
      setError(userMessage(failure));

      return;
    } finally {
      onPendingChange(false);
    }

    onDone();
    toast.success(`${plural(count, "archived thread")} deleted`);
  }

  const summary =
    count === 0
      ? "No selected thread can be deleted."
      : `${plural(count, "thread")} will be deleted${
          worktrees > 0 ? `, with the ${plural(worktrees, "worktree")} Chef created for them` : ""
        }.`;

  return (
    <form className="contents" onSubmit={(event) => void remove(event)}>
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconTrashCan />
        </AlertDialogMedia>
        <AlertDialogTitle>Delete {plural(threads.length, "archived thread")}?</AlertDialogTitle>
        <AlertDialogDescription>
          Deletes the selected threads, including their conversations and any uncommitted changes in
          their worktrees. Branches and your repository checkouts stay on disk. This can’t be
          undone.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {summary}
        {running > 0 &&
          ` ${plural(running, "thread")} still running will be kept; stop ${
            running === 1 ? "it" : "them"
          } first to delete ${running === 1 ? "it" : "them"}.`}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <Button type="submit" variant="destructive" disabled={count === 0 || pending}>
          {pending && <Spinner aria-hidden />}
          {count === 0 ? "Delete" : `Delete ${plural(count, "thread")}`}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
