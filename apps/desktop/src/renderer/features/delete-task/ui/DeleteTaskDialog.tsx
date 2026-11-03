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
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useBusyTaskIds, userMessage } from "../../../shared/api";
import { plural } from "../../../shared/lib/plural";

export function DeleteTaskDialog({
  task,
  open,
  onOpenChange,
}: {
  task: Task;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const worktrees = task.mode === "worktree" ? task.workspaces.length : 0;
  const running = useBusyTaskIds().has(task.id);

  async function remove() {
    setPending(true);

    try {
      await desktop.request({ type: "delete-task", taskId: task.id });
    } catch (failure) {
      toast.error(userMessage(failure));

      return;
    } finally {
      setPending(false);
    }

    onOpenChange(false);
    toast.success(`“${task.name}” deleted`);

    if (router.matchRoute({ to: "/tasks/$taskId", params: { taskId: task.id } }))
      await navigate({ to: "/" });
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconTrashCan />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete “{task.name}” permanently?</AlertDialogTitle>
          <AlertDialogDescription>
            {worktrees > 0
              ? `Deletes its thread and any uncommitted changes in the ${plural(worktrees, "worktree")} Chef created for it.`
              : "Deletes its thread."}{" "}
            Branches and your repository checkouts stay on disk. This can’t be undone.
            {running && " An agent or terminal is still running in it; stop it first."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending || running}
            onClick={() => void remove()}
          >
            {pending && <Spinner aria-hidden />}Delete permanently
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
