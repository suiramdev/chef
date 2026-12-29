import { plural } from "@chef/client-runtime/plural";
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
import type { ReactNode } from "react";

export function PruneAllArchivedView({
  available,
  open,
  onOpen,
  onOpenChange,
  children,
}: {
  available: boolean;
  open: boolean;
  onOpen(): void;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <>
      {available && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="absolute top-2.5 right-7"
                aria-label="Prune all archived missions"
                onClick={onOpen}
              />
            }
          >
            <IconBroom aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Prune all</TooltipContent>
        </Tooltip>
      )}
      <AlertDialog open={open} onOpenChange={onOpenChange}>
        <AlertDialogContent>{children}</AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function PruneAllConfirmationView({
  deletable,
  worktrees,
  running,
  pending,
  onPrune,
}: {
  deletable: number;
  worktrees: number;
  running: number;
  pending: boolean;
  onPrune(): void;
}) {
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconBroom />
        </AlertDialogMedia>
        <AlertDialogTitle>Prune all archived missions?</AlertDialogTitle>
        <AlertDialogDescription>
          {deletable === 0
            ? "Every archived mission is still running. Stop them first."
            : `Permanently deletes ${plural(deletable, "mission")} and their conversations${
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
          disabled={deletable === 0 || pending}
          onClick={onPrune}
        >
          {pending && <Spinner aria-hidden />}
          Prune all
        </Button>
      </AlertDialogFooter>
    </>
  );
}
