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
import { Checkbox } from "@chef/ui/components/checkbox";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { useArchiveConfirmation } from "../../../shared/model";
import { useArchiveMission } from "../model/archive-mission";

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
  const archiveMission = useArchiveMission();
  const { setEnabled } = useArchiveConfirmation("mission");
  const checkboxId = useId();
  const [pending, setPending] = useState(false);
  const [dontAsk, setDontAsk] = useState(false);
  const active =
    view.status === "ready" &&
    view.snapshot.activity.some((activity) => activity.missionId === mission.id);

  async function archive() {
    setPending(true);
    const done = await archiveMission(mission);
    setPending(false);

    if (!done) return;
    if (dontAsk) setEnabled(false);
    onOpenChange(false);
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
        <AlertDialogFooter className="sm:items-center sm:justify-between">
          <label htmlFor={checkboxId} className="flex items-center gap-2 text-sm">
            <Checkbox
              id={checkboxId}
              checked={dontAsk}
              disabled={pending}
              onCheckedChange={setDontAsk}
            />
            Don’t ask again
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={() => void archive()}>
              {pending && <Spinner />}Archive
            </AlertDialogAction>
          </div>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
