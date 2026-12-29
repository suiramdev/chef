import type { Mission } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";
import { useArchiveMission } from "../model/use-archive-mission";
import { ArchiveMissionDialogView } from "./ArchiveMissionDialogView";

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
  const { archive, pending } = useArchiveMission(mission, () => onOpenChange(false));
  const active =
    view.status === "ready" &&
    view.snapshot.activity.some((activity) => activity.missionId === mission.id);

  return (
    <ArchiveMissionDialogView
      name={mission.name}
      worktrees={
        mission.mode === "worktree" ? (mission.workspaces.length > 1 ? "several" : "one") : "none"
      }
      active={active}
      pending={pending}
      open={open}
      onOpenChange={onOpenChange}
      onArchive={() => void archive()}
    />
  );
}
