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
import { Spinner } from "@chef/ui/components/spinner";
import { useState } from "react";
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
  const [pending, setPending] = useState(false);

  async function remove() {
    setPending(true);
    onDeleting?.();

    try {
      await desktop.request({ type: "delete-draft", draftId: draft.id });
    } catch (failure) {
      toast.error(`Couldn't delete the draft: ${userMessage(failure)}`);
      onOpenChange(false);

      return;
    } finally {
      setPending(false);
    }

    onOpenChange(false);
    onDeleted?.();
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The draft is removed for good. Missions it already started stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={() => void remove()}>
            {pending && <Spinner />}Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
