import { plural } from "@chef/client-runtime/plural";
import type { Mission } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useBusyMissionIds, userMessage } from "../../../shared/api";
import { PruneArchivedMissionsView, PruneFormView } from "./PruneArchivedMissionsView";

export function PruneArchivedMissions({ missions }: { missions: ReadonlyArray<Mission> }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  return (
    <PruneArchivedMissionsView open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <PruneForm
        missions={missions}
        pending={pending}
        onPendingChange={setPending}
        onDone={() => setOpen(false)}
      />
    </PruneArchivedMissionsView>
  );
}

function PruneForm({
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
  const [openedAt] = useState(Date.now);
  const [hours, setHours] = useState("24");
  const [error, setError] = useState<string>();
  const threshold = hours.trim() === "" ? Number.NaN : Number(hours);
  const valid = Number.isFinite(threshold) && threshold >= 0;
  const cutoff = valid ? new Date(openedAt - threshold * 60 * 60_000).toISOString() : "";

  const old = valid
    ? missions.filter((mission) => mission.archivedAt !== null && mission.archivedAt <= cutoff)
    : [];

  const running = old.filter((mission) => busy.has(mission.id)).length;
  const count = old.length - running;
  const worktrees = old.reduce(
    (total, mission) =>
      total +
      (mission.mode === "worktree" && !busy.has(mission.id) ? mission.workspaces.length : 0),
    0,
  );

  async function prune() {
    onPendingChange(true);
    setError(undefined);

    try {
      await desktop.request({ type: "prune-archived-missions", olderThanHours: threshold });
    } catch (failure) {
      setError(userMessage(failure));

      return;
    } finally {
      onPendingChange(false);
    }

    onDone();
    toast.success(`${plural(count, "archived mission")} pruned`);
  }

  return (
    <PruneFormView
      hours={hours}
      valid={valid}
      total={missions.length}
      count={count}
      running={running}
      worktrees={worktrees}
      pending={pending}
      error={error}
      onHoursChange={setHours}
      onPrune={() => void prune()}
    />
  );
}
