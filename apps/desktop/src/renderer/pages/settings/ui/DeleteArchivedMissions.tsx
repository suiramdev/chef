import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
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
  AlertDialogTrigger,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, useBusyMissionIds, userMessage } from "../../../shared/api";
import { plural } from "../../../shared/lib/plural";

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
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger
        render={<Button type="button" variant="destructive" size="sm" disabled={pending} />}
      >
        Delete
      </AlertDialogTrigger>
      <AlertDialogContent>
        <DeleteForm
          missions={missions}
          pending={pending}
          onPendingChange={onPendingChange}
          onDone={() => {
            setOpen(false);
            onDeleted();
          }}
        />
      </AlertDialogContent>
    </AlertDialog>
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

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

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

  const description =
    count === 0
      ? `The selected ${missions.length === 1 ? "mission is" : "missions are"} still running. Stop ${
          missions.length === 1 ? "it" : "them"
        } first.`
      : `Deletes ${plural(count, "mission")} and their conversations${
          worktrees > 0 ? `, plus uncommitted changes in ${plural(worktrees, "worktree")}` : ""
        }. Branches and your repository checkouts stay on disk. This can’t be undone.${
          running > 0 ? ` ${plural(running, "running mission")} will be kept.` : ""
        }`;

  return (
    <form className="contents" onSubmit={(event) => void remove(event)}>
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconTrashCan />
        </AlertDialogMedia>
        <AlertDialogTitle>Delete {plural(missions.length, "archived mission")}?</AlertDialogTitle>
        <AlertDialogDescription aria-live="polite">{description}</AlertDialogDescription>
      </AlertDialogHeader>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <Button type="submit" variant="destructive" disabled={count === 0 || pending}>
          {pending && <Spinner aria-hidden />}
          {count === 0 ? "Delete" : `Delete ${plural(count, "mission")}`}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
