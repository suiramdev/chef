import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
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

    desktop.changeBot({ type: "archive-bot", botId: agent.id, archived: true }).then(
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
            <IconTrashCan />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete {agent.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            You can no longer mention it or ask it for help, and its name becomes free. Its replies
            stay in your missions.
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
