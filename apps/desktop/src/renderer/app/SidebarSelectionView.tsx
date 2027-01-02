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
import {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
} from "@chef/ui/components/context-menu";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMailCheck } from "@pixilui/icons/react/mail-check";
import { IconUndo } from "@pixilui/icons/react/undo";
import { IconUnread } from "@pixilui/icons/react/unread";
import type { ComponentProps, ReactNode } from "react";

export function SelectionMenuItemsView({
  total,
  missions,
  archived,
  unread,
  handOff,
  archiveLabel,
  deleteLabel,
  separated,
  onMark,
  onUnarchive,
  onArchive,
  onDelete,
}: {
  total: number;
  missions: number;
  archived: number;
  unread: boolean;
  handOff?: ReactNode;
  archiveLabel?: string;
  deleteLabel?: string;
  separated: boolean;
  onMark(): void;
  onUnarchive(): void;
  onArchive(): void;
  onDelete(): void;
}) {
  return (
    <>
      <ContextMenuGroup>
        <ContextMenuLabel>{total} selected</ContextMenuLabel>
        {missions > 0 && (
          <>
            <ContextMenuItem onClick={onMark}>
              {unread ? <IconMailCheck aria-hidden="true" /> : <IconUnread aria-hidden="true" />}
              Mark {plural(missions, "mission")} as {unread ? "read" : "unread"}
            </ContextMenuItem>
            {handOff}
          </>
        )}
        {archived > 0 && (
          <ContextMenuItem onClick={onUnarchive}>
            <IconUndo aria-hidden="true" />
            Unarchive {plural(archived, "mission")}
          </ContextMenuItem>
        )}
        {archiveLabel !== undefined && (
          <ContextMenuItem onClick={onArchive}>
            <IconArchive aria-hidden="true" />
            Archive {archiveLabel}
          </ContextMenuItem>
        )}
      </ContextMenuGroup>
      {deleteLabel !== undefined && (
        <>
          {separated && <ContextMenuSeparator />}
          <ContextMenuItem variant="destructive" onClick={onDelete}>
            <IconDelete aria-hidden="true" />
            Delete {deleteLabel}
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

export function BulkConfirmationView({
  action,
  label,
  description,
  children,
  onConfirm,
}: {
  action: "archive" | "delete";
  label: string;
  description: string;
  children: ReactNode;
  onConfirm(): void;
}) {
  const archiving = action === "archive";
  const Icon = archiving ? IconArchive : IconDelete;

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogMedia>
          <Icon />
        </AlertDialogMedia>
        <AlertDialogTitle>
          {archiving ? `Archive ${label}?` : `Delete ${label} permanently?`}
        </AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <ul
        aria-label={archiving ? "Items to archive" : "Items to delete"}
        className="max-h-40 min-w-0 scroll-fade overflow-y-auto text-body"
      >
        {children}
      </ul>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button type="button" variant={archiving ? "default" : "destructive"} onClick={onConfirm}>
          {archiving ? "Archive" : "Delete permanently"}
        </Button>
      </AlertDialogFooter>
    </>
  );
}

export function SidebarSelectionView({
  count,
  confirming,
  confirmation,
  children,
  onClickCapture,
  onContextMenuCapture,
  onKeyDown,
  onCancel,
}: {
  count: number;
  confirming: boolean;
  confirmation?: ReactNode;
  children: ReactNode;
  onClickCapture?: ComponentProps<"div">["onClickCapture"];
  onContextMenuCapture?: ComponentProps<"div">["onContextMenuCapture"];
  onKeyDown?: ComponentProps<"div">["onKeyDown"];
  onCancel(): void;
}) {
  return (
    <>
      <div
        className="contents"
        onClickCapture={onClickCapture}
        onContextMenuCapture={onContextMenuCapture}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
      <span role="status" className="sr-only">
        {count > 0 && `${plural(count, "sidebar item")} selected`}
      </span>
      <AlertDialog open={confirming} onOpenChange={(open) => !open && onCancel()}>
        <AlertDialogContent>{confirmation}</AlertDialogContent>
      </AlertDialog>
    </>
  );
}
