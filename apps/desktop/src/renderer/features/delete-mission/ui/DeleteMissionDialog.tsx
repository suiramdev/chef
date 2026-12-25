import { plural } from "@chef/client-runtime/plural";
import type { Mission } from "@chef/domain";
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
import { useNavigate, useRouter } from "@tanstack/react-router";
import { toast } from "sonner";

import { desktop, useBusyMissionIds, userMessage } from "../../../shared/api";
import { usePendingMissionDeletionsStore } from "../../../shared/model";

export function DeleteMissionDialog({
  mission,
  open,
  onOpenChange,
}: {
  mission: Mission;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const worktrees = mission.mode === "worktree" ? mission.workspaces.length : 0;
  const running = useBusyMissionIds().has(mission.id);

  function remove() {
    onOpenChange(false);
    const token = usePendingMissionDeletionsStore.getState().beginDeletion([mission.id]);

    if (router.matchRoute({ to: "/missions/$missionId", params: { missionId: mission.id } }))
      void navigate({ to: "/" });

    desktop.request({ type: "delete-mission", missionId: mission.id }).then(
      () => toast.success(`“${mission.name}” deleted`),
      (failure) => {
        usePendingMissionDeletionsStore.getState().revertDeletion([mission.id], token);
        toast.error(userMessage(failure));
      },
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete “{mission.name}” permanently?</AlertDialogTitle>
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
          <Button type="button" variant="destructive" onClick={remove}>
            Delete permanently
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
