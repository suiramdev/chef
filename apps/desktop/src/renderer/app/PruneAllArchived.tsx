import { plural } from "@chef/client-runtime/plural";
import type { Mission } from "@chef/domain";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, serverOf, userMessage } from "../shared/api";
import { PruneAllArchivedView, PruneAllConfirmationView } from "./PruneAllArchivedView";

export function PruneAllArchived({
  missions,
  busy,
}: {
  missions: ReadonlyArray<Mission>;
  busy: ReadonlySet<string>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  return (
    <PruneAllArchivedView
      available={missions.length > 0}
      open={open}
      onOpen={() => setOpen(true)}
      onOpenChange={(next) => !pending && setOpen(next)}
    >
      <PruneAllConfirmation
        archived={missions}
        busy={busy}
        pending={pending}
        onPendingChange={setPending}
        onDone={() => setOpen(false)}
      />
    </PruneAllArchivedView>
  );
}

function PruneAllConfirmation({
  archived,
  busy,
  pending,
  onPendingChange,
  onDone,
}: {
  archived: ReadonlyArray<Mission>;
  busy: ReadonlySet<string>;
  pending: boolean;
  onPendingChange(pending: boolean): void;
  onDone(): void;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [missions] = useState(archived);
  const deletable = missions.filter((mission) => !busy.has(mission.id));
  const running = missions.length - deletable.length;
  const worktrees = deletable.reduce(
    (total, mission) => total + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );

  async function prune() {
    onPendingChange(true);

    const groups = [...Map.groupBy(deletable, (mission) => serverOf(mission.id)).values()];
    const results = await Promise.allSettled(
      groups.map(async (group) => {
        const [first, ...rest] = group.map((mission) => mission.id);

        if (first === undefined) return [];

        await desktop.request({ type: "delete-archived-missions", missionIds: [first, ...rest] });

        return group;
      }),
    );

    onPendingChange(false);
    onDone();

    const pruned = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));

    for (const result of results)
      if (result.status === "rejected") toast.error(userMessage(result.reason));

    if (pruned.length > 0) toast.success(`${plural(pruned.length, "archived mission")} pruned`);

    if (
      pruned.some((mission) =>
        router.matchRoute({ to: "/missions/$missionId", params: { missionId: mission.id } }),
      )
    )
      await navigate({ to: "/" });
  }

  return (
    <PruneAllConfirmationView
      deletable={deletable.length}
      worktrees={worktrees}
      running={running}
      pending={pending}
      onPrune={() => void prune()}
    />
  );
}
