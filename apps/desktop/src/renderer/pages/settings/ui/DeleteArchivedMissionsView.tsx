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
  AlertDialogTrigger,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconDelete } from "@pixilui/icons/react/delete";
import type { ReactNode } from "react";

export function DeleteArchivedMissionsView({
  open,
  pending,
  onOpenChange,
  children,
}: {
  open: boolean;
  pending: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogTrigger
        render={<Button type="button" variant="destructive" size="sm" disabled={pending} />}
      >
        Delete
      </AlertDialogTrigger>
      <AlertDialogContent>{children}</AlertDialogContent>
    </AlertDialog>
  );
}

export function DeleteFormView({
  selected,
  count,
  running,
  worktrees,
  pending,
  error,
  onDelete,
}: {
  selected: number;
  count: number;
  running: number;
  worktrees: number;
  pending: boolean;
  error: string | undefined;
  onDelete(): void;
}) {
  const description =
    count === 0
      ? `The selected ${selected === 1 ? "mission is" : "missions are"} still running. Stop ${
          selected === 1 ? "it" : "them"
        } first.`
      : `Deletes ${plural(count, "mission")} and their conversations${
          worktrees > 0 ? `, plus uncommitted changes in ${plural(worktrees, "worktree")}` : ""
        }. Branches and your repository checkouts stay on disk. This can’t be undone.${
          running > 0 ? ` ${plural(running, "running mission")} will be kept.` : ""
        }`;

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();

        if (!pending) onDelete();
      }}
    >
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconDelete />
        </AlertDialogMedia>
        <AlertDialogTitle>Delete {plural(selected, "archived mission")}?</AlertDialogTitle>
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
          {count === 0 ? "Delete" : `Delete ${plural(count, "mission")}`}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
