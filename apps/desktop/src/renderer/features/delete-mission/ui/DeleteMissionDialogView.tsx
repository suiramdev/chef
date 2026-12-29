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
import { IconDelete } from "@pixilui/icons/react/delete";

export function DeleteMissionDialogView({
  name,
  worktrees,
  running,
  open,
  onOpenChange,
  onDelete,
}: {
  name: string;
  worktrees: number;
  running: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  onDelete(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete “{name}” permanently?</AlertDialogTitle>
          <AlertDialogDescription>
            {worktrees > 0
              ? `Deletes its conversations and any uncommitted changes in the ${plural(worktrees, "worktree")} Chef created for it.`
              : "Deletes its conversations."}{" "}
            Branches and your repository checkouts stay on disk. This can’t be undone.
            {running && " Its running agent and terminals will be stopped."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" onClick={onDelete}>
            Delete permanently
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
