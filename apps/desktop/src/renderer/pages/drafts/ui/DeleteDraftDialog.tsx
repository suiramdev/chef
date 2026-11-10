import type { Draft } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

export function DeleteDraftDialog({
  draft,
  title = draft.title,
  open,
  onOpenChange,
  onDeleting,
  onDeleted,
}: {
  draft: Draft;
  title?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleting?: () => void;
  onDeleted?: () => void;
}) {
  function remove() {
    onDeleting?.();
    onOpenChange(false);

    desktop.request({ type: "delete-draft", draftId: draft.id }).then(
      () => onDeleted?.(),
      (failure) => toast.error(`Couldn't delete the draft: ${userMessage(failure)}`),
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The draft is removed for good. Missions it already started stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={remove}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
