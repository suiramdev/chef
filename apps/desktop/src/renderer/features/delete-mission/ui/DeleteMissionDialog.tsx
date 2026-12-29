import type { Mission } from "@chef/domain";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { toast } from "sonner";

import { desktop, useBusyMissionIds, userMessage } from "../../../shared/api";
import { usePendingMissionDeletionsStore } from "../../../shared/model";
import { DeleteMissionDialogView } from "./DeleteMissionDialogView";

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
    <DeleteMissionDialogView
      name={mission.name}
      worktrees={worktrees}
      running={running}
      open={open}
      onOpenChange={onOpenChange}
      onDelete={remove}
    />
  );
}
