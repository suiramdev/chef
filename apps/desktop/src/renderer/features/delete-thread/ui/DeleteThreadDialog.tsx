import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { Thread } from "@chef/domain";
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
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function DeleteThreadDialog({
  thread,
  open,
  onOpenChange,
}: {
  thread: Thread;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { view } = useDesktopState();
  const router = useRouter();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const worktrees = thread.mode === "worktree" ? thread.workspaces.length : 0;
  const running =
    view.status === "ready" &&
    (view.snapshot.activity.some((entry) => entry.threadId === thread.id) ||
      view.snapshot.sessions.some(
        (session) =>
          session.kind === "terminal" &&
          session.status === "running" &&
          session.threadId === thread.id,
      ));

  async function remove() {
    setPending(true);

    try {
      await desktop.request({ type: "delete-thread", threadId: thread.id });
    } catch (failure) {
      toast.error(userMessage(failure));

      return;
    } finally {
      setPending(false);
    }

    onOpenChange(false);
    toast.success(`“${thread.name}” deleted`);

    if (router.matchRoute({ to: "/threads/$threadId", params: { threadId: thread.id } }))
      await navigate({ to: "/" });
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconTrashCan />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete “{thread.name}” permanently?</AlertDialogTitle>
          <AlertDialogDescription>
            {worktrees > 0
              ? `Deletes its conversation and any uncommitted changes in the ${plural(worktrees, "worktree")} Chef created for it.`
              : "Deletes its conversation."}{" "}
            Branches and your repository checkouts stay on disk. This can’t be undone.
            {running && " An agent or terminal is still running in it; stop it first."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending || running}
            onClick={() => void remove()}
          >
            {pending && <Spinner aria-hidden />}Delete permanently
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
