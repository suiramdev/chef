import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconCopyCheck } from "@pixilui/icons/react/copy-check";
import { IconDiff } from "@pixilui/icons/react/diff";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconMinus } from "@pixilui/icons/react/minus";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconUndo } from "@pixilui/icons/react/undo";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { ReactNode } from "react";

type FileStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "untracked"
  | "conflicted";

const fileStatuses: Record<FileStatus, { label: string; Icon: typeof IconAdd; color: string }> = {
  added: { label: "Added", Icon: IconAdd, color: "text-diff-added-foreground" },
  modified: {
    label: "Modified",
    Icon: IconDiff,
    color: "text-diff-modified-foreground",
  },
  deleted: { label: "Deleted", Icon: IconMinus, color: "text-diff-removed-foreground" },
  renamed: { label: "Renamed", Icon: IconArrowRight, color: "text-diff-moved-foreground" },
  copied: { label: "Copied", Icon: IconCopyCheck, color: "text-diff-moved-foreground" },
  untracked: { label: "Untracked", Icon: IconProgress, color: "text-diff-added-foreground" },
  conflicted: { label: "Conflicted", Icon: IconWarning, color: "text-destructive" },
};

export function ChangedFileRowView({
  path,
  status,
  staged,
  additions,
  deletions,
  open,
  busy = false,
  disabled = false,
  readOnly = false,
  children,
  onOpenChange,
  onStage,
  onUnstage,
  onDiscard,
}: {
  path: string;
  status: FileStatus;
  staged: boolean;
  additions?: number;
  deletions?: number;
  open: boolean;
  busy?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  children?: ReactNode;
  onOpenChange(open: boolean): void;
  onStage(): void;
  onUnstage(): void;
  onDiscard(): void;
}) {
  const separator = path.lastIndexOf("/");
  const directory = path.slice(0, separator + 1);
  const name = path.slice(separator + 1);
  const { Icon, label, color } = fileStatuses[status];
  const counted = additions !== undefined && deletions !== undefined;
  const countsLabel = counted
    ? `${additions} added lines, ${deletions} removed lines`
    : "Line counts unavailable";

  return (
    <li className="group/row min-w-0">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex min-w-0 items-center hover:bg-hover has-focus-visible:bg-hover">
          <CollapsibleTrigger
            aria-label={`${path} — ${staged ? "Staged" : "Working tree"}`}
            title={path}
            render={
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-1 pl-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
          >
            <IconForward aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span role="img" aria-label={label} title={label} className={`flex shrink-0 ${color}`}>
              <Icon still aria-hidden="true" className="size-3.5" />
            </span>
            <span className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="truncate font-medium">{name}</span>
              {directory && (
                <span className="truncate text-xs text-muted-foreground">{directory}</span>
              )}
            </span>
            <span
              role="img"
              aria-label={countsLabel}
              title={countsLabel}
              className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums"
            >
              {counted ? (
                <>
                  <span className="text-diff-added-foreground">+{additions}</span>
                  <span className="text-diff-removed-foreground">−{deletions}</span>
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </span>
          </CollapsibleTrigger>
          {!readOnly && (
            <div
              className={`flex shrink-0 items-center pr-1.5 transition-opacity duration-100 ease-out motion-reduce:transition-none ${busy ? "" : "pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100"}`}
            >
              {busy ? (
                <span className="flex size-6 items-center justify-center">
                  <Spinner aria-hidden="true" />
                </span>
              ) : staged ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Unstage ${path}`}
                  title="Unstage"
                  disabled={disabled}
                  onClick={onUnstage}
                >
                  <IconMinus aria-hidden="true" />
                </Button>
              ) : (
                <>
                  {status !== "conflicted" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Discard changes to ${path}`}
                      title={status === "untracked" ? "Delete file" : "Discard changes"}
                      disabled={disabled}
                      onClick={onDiscard}
                    >
                      <IconUndo aria-hidden="true" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={
                      status === "conflicted" ? `Mark ${path} as resolved` : `Stage ${path}`
                    }
                    title={status === "conflicted" ? "Mark as resolved" : "Stage"}
                    disabled={disabled}
                    onClick={onStage}
                  >
                    <IconAdd aria-hidden="true" />
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
        <CollapsibleContent>{open && children}</CollapsibleContent>
      </Collapsible>
    </li>
  );
}

export function FileDiffSectionView({
  path,
  originalPath,
  staged,
  reading,
  children,
}: {
  path: string;
  originalPath: string | null;
  staged: boolean;
  reading: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label="File diff"
      aria-busy={reading}
      className="min-w-0 space-y-2 border-t bg-card"
    >
      {originalPath && (
        <p className="px-3 pt-3 text-xs break-all text-muted-foreground">
          {originalPath} → {path}
        </p>
      )}
      <p className="sr-only">
        {staged ? "Staged changes: HEAD → index" : "Working tree changes: index → file"}
      </p>
      {reading && (
        <p role="status" className="sr-only">
          Reading file diff…
        </p>
      )}
      {children}
    </section>
  );
}

export function FileDiffLoadingView() {
  return (
    <div aria-hidden="true" className="space-y-3 px-3 py-4">
      <div className="h-2 w-2/3 rounded-sm bg-muted" />
      <div className="h-2 w-1/2 rounded-sm bg-muted" />
      <div className="h-2 w-3/4 rounded-sm bg-muted" />
    </div>
  );
}

export function FileDiffErrorView({ message }: { message: string }) {
  return (
    <p role="alert" className="px-3 py-4 text-sm text-destructive">
      {message}
    </p>
  );
}

export function NoFileDiffView({ reason }: { reason: "binary" | "empty" }) {
  return (
    <p className="px-3 py-4 text-sm text-muted-foreground">
      {reason === "binary"
        ? "This file contains binary or non-UTF-8 data. Review it in your local editor."
        : "This file is empty."}
    </p>
  );
}
