import type { Draft } from "@chef/domain";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { DeleteDraftDialogView } from "./DeleteDraftDialogView";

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
    <DeleteDraftDialogView
      title={title}
      open={open}
      onOpenChange={onOpenChange}
      onDelete={remove}
    />
  );
}
