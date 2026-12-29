import { plural } from "@chef/client-runtime/plural";
import type { Mission } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useBusyMissionIds, userMessage } from "../../../shared/api";
import { DeleteArchivedMissionsView, DeleteFormView } from "./DeleteArchivedMissionsView";

export function DeleteArchivedMissions({
  missions,
  pending,
  onPendingChange,
  onDeleted,
}: {
  missions: ReadonlyArray<Mission>;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <DeleteArchivedMissionsView open={open} pending={pending} onOpenChange={setOpen}>
      <DeleteForm
        missions={missions}
        pending={pending}
        onPendingChange={onPendingChange}
        onDone={() => {
          setOpen(false);
          onDeleted();
        }}
      />
    </DeleteArchivedMissionsView>
  );
}

function DeleteForm({
  missions,
  pending,
  onPendingChange,
  onDone,
}: {
  missions: ReadonlyArray<Mission>;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onDone: () => void;
}) {
  const busy = useBusyMissionIds();
  const [error, setError] = useState<string>();
  const deletable = missions.filter((mission) => !busy.has(mission.id));
  const running = missions.length - deletable.length;
  const count = deletable.length;
  const worktrees = deletable.reduce(
    (total, mission) => total + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );

  async function remove() {
    const [first, ...rest] = deletable.map((mission) => mission.id);

    if (first === undefined || pending) return;
    onPendingChange(true);
    setError(undefined);

    try {
      await desktop.request({ type: "delete-archived-missions", missionIds: [first, ...rest] });
    } catch (failure) {
      setError(userMessage(failure));

      return;
    } finally {
      onPendingChange(false);
    }

    onDone();
    toast.success(`${plural(count, "archived mission")} deleted`);
  }

  return (
    <DeleteFormView
      selected={missions.length}
      count={count}
      running={running}
      worktrees={worktrees}
      pending={pending}
      error={error}
      onDelete={() => void remove()}
    />
  );
}
