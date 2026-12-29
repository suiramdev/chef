import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Spinner } from "@chef/ui/components/spinner";
import { IconArchive } from "@pixilui/icons/react/archive";

export function ArchiveMissionDialogView({
  name,
  worktrees,
  active,
  pending,
  open,
  onOpenChange,
  onArchive,
}: {
  name: string;
  worktrees: "none" | "one" | "several";
  active: boolean;
  pending: boolean;
  open: boolean;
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
            The mission becomes read-only and moves to Archived, at the bottom of the sidebar.
            {worktrees !== "none" &&
              (worktrees === "several"
                ? " Its worktrees stay on disk."
                : " Its worktree stays on disk.")}{" "}
            You can unarchive it or delete it permanently from there.
            {active &&
              " Its agent is still working and keeps running; archiving doesn't stop it or discard its state."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={onArchive}>
            {pending && <Spinner />}Archive
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
