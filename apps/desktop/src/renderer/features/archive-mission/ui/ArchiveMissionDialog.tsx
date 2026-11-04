import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import type { Mission } from "@chef/domain";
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
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";

export function ArchiveMissionDialog({
  mission,
  open,
  onOpenChange,
}: {
  mission: Mission;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { view } = useDesktopState();
  const router = useRouter();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const active =
    view.status === "ready" &&
    view.snapshot.activity.some((activity) => activity.missionId === mission.id);

  async function archive() {
    setPending(true);

    try {
      await desktop.request({
        type: "set-mission-archived",
        missionId: mission.id,
        archived: true,
      });
    } catch (failure) {
      toast.error(userMessage(failure));

      return;
    } finally {
      setPending(false);
    }

    onOpenChange(false);
    toast.success("Mission archived", {
      action: {
        label: "Undo",
        onClick: () => {
          desktop
            .request({ type: "set-mission-archived", missionId: mission.id, archived: false })
            .catch((failure: Error) => toast.error(userMessage(failure)));
        },
      },
    });

    if (router.matchRoute({ to: "/missions/$missionId", params: { missionId: mission.id } }))
      await navigate({ to: "/" });
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconArchive />
          </AlertDialogMedia>
          <AlertDialogTitle>Archive “{mission.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The mission will be hidden from the sidebar.
            {mission.mode === "worktree" &&
              (mission.workspaces.length > 1
                ? " Its worktrees stay on disk."
                : " Its worktree stays on disk.")}{" "}
            You can restore it or delete it permanently from Settings → Archived missions.
            {active &&
              " Its agent is still working and keeps running; archiving doesn't stop it or discard its state."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={() => void archive()}>
            {pending && <Spinner />}Archive
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
