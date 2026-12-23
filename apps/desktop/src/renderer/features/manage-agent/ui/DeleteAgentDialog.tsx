import type { Bot } from "@chef/domain";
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
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

export function DeleteAgentDialog({
  agent,
  open,
  onOpenChange,
  onDeleted,
}: {
  agent: Bot;
  open: boolean;
  onOpenChange(open: boolean): void;
  onDeleted?(): void;
}) {
  function remove() {
    onOpenChange(false);

    desktop.changeBot({ type: "delete-bot", botId: agent.id }).then(
      () => {
        toast.success(`${agent.name} deleted`);
        onDeleted?.();
      },
      (failure) => toast.error(userMessage(failure)),
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete {agent.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its chat with you is deleted too. You can no longer mention it or ask it for help, and
            its name becomes free. Its replies stay in your missions.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" onClick={remove}>
            Delete agent
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
