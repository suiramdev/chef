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
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconBroom } from "@pixilui/icons/react/broom";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, serverOf, userMessage } from "../shared/api";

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
    <>
      {missions.length > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="absolute top-2.5 right-7"
                aria-label="Prune all archived missions"
                onClick={() => setOpen(true)}
              />
            }
          >
            <IconBroom aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Prune all</TooltipContent>
        </Tooltip>
      )}
      <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <AlertDialogContent>
          <PruneAllConfirmation
            archived={missions}
            busy={busy}
            pending={pending}
            onPendingChange={setPending}
            onDone={() => setOpen(false)}
          />
        </AlertDialogContent>
      </AlertDialog>
    </>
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
    <>
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconBroom />
        </AlertDialogMedia>
        <AlertDialogTitle>Prune all archived missions?</AlertDialogTitle>
        <AlertDialogDescription>
          {deletable.length === 0
            ? "Every archived mission is still running. Stop them first."
            : `Permanently deletes ${plural(deletable.length, "mission")} and their conversations${
                worktrees > 0
                  ? `, plus uncommitted changes in ${plural(worktrees, "worktree")}`
                  : ""
              }. Branches and your repository checkouts stay on disk. This can’t be undone.${
                running > 0 ? ` ${plural(running, "running mission")} will be kept.` : ""
              }`}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <Button
          type="button"
          variant="destructive"
          disabled={deletable.length === 0 || pending}
          onClick={() => void prune()}
        >
          {pending && <Spinner aria-hidden />}
          Prune all
        </Button>
      </AlertDialogFooter>
    </>
  );
}
