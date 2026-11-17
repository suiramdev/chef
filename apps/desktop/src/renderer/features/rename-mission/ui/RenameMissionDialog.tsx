import type { Mission } from "@chef/domain";
import type { ReactElement } from "react";

import { desktop } from "../../../shared/api";
import { RenameDialog } from "../../../shared/ui/rename-dialog";

export interface RenameMissionDialogProps {
  mission: Mission;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RenameMissionDialog({
  mission,
  open,
  onOpenChange,
}: RenameMissionDialogProps): ReactElement {
  return (
    <RenameDialog
      subject="mission"
      name={mission.name}
      open={open}
      onOpenChange={onOpenChange}
      onRename={async (name) => {
        await desktop.request({ type: "rename-mission", missionId: mission.id, name });
      }}
    />
  );
}
