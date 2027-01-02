import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Speck } from "@chef/ui/components/speck";
import { WithTooltip } from "@chef/ui/components/tooltip";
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

  const stageLabel = status === "conflicted" ? `Mark ${path} as resolved` : `Stage ${path}`;

  return (
    <li className="group/row min-w-0">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex min-w-0 items-center hover:bg-hover has-focus-visible:bg-hover">
          <WithTooltip
            side="left"
            label={[path, label, ...(counted ? [] : [countsLabel])].join(" · ")}
          >
            <CollapsibleTrigger
              aria-label={`${path} — ${staged ? "Staged" : "Working tree"}`}
              render={
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-1 pl-2 text-left text-body outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                />
              }
            >
              <IconForward aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span role="img" aria-label={label} className={`flex shrink-0 ${color}`}>
                <Icon still aria-hidden="true" className="size-3.5" />
              </span>
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="truncate weight-semibold">{name}</span>
                {directory && (
                  <span className="truncate text-caption text-muted-foreground">{directory}</span>
                )}
              </span>
              <span
                role="img"
                aria-label={countsLabel}
                className="flex shrink-0 items-center gap-1.5 text-caption tabular-nums"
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
          </WithTooltip>
          {!readOnly && (
            <div
              className={`flex shrink-0 items-center pr-1.5 transition-opacity duration-100 ease-out motion-reduce:transition-none ${busy ? "" : "pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100"}`}
            >
              {busy ? (
                <span className="flex size-6 items-center justify-center">
                  <Speck state="busy" />
                </span>
              ) : staged ? (
                <WithTooltip label={`Unstage ${path}`}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Unstage ${path}`}
                    disabled={disabled}
                    onClick={onUnstage}
                  >
                    <IconMinus aria-hidden="true" />
                  </Button>
                </WithTooltip>
              ) : (
                <>
                  {status !== "conflicted" && (
                    <WithTooltip
                      label={
                        status === "untracked" ? `Delete ${path}` : `Discard changes to ${path}`
                      }
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Discard changes to ${path}`}
                        disabled={disabled}
                        onClick={onDiscard}
                      >
                        <IconUndo aria-hidden="true" />
                      </Button>
                    </WithTooltip>
                  )}
                  <WithTooltip label={stageLabel}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={stageLabel}
                      disabled={disabled}
                      onClick={onStage}
                    >
                      <IconAdd aria-hidden="true" />
                    </Button>
                  </WithTooltip>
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
      className="min-w-0 flex flex-col gap-2 border-t bg-card"
    >
      {originalPath && (
        <p className="px-3 pt-3 text-caption break-all text-muted-foreground">
          {originalPath} → {path}
        </p>
      )}
      <p className="sr-only">
        {staged ? "Staged changes: HEAD → index" : "Working tree changes: index → file"}
      </p>
      <p role="status" className="sr-only">
        {reading && "Reading file diff…"}
      </p>
      {children}
    </section>
  );
}

export function FileDiffLoadingView() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 px-3 py-4">
      <div className="h-2 w-2/3 rounded-sm bg-muted" />
      <div className="h-2 w-1/2 rounded-sm bg-muted" />
      <div className="h-2 w-3/4 rounded-sm bg-muted" />
    </div>
  );
}

export function FileDiffErrorView({ message }: { message: string }) {
  return (
    <p role="alert" className="px-3 py-4 text-body text-destructive">
      {message}
    </p>
  );
}

export function NoFileDiffView({ reason }: { reason: "binary" | "empty" }) {
  return (
    <p className="px-3 py-4 text-body text-muted-foreground">
      {reason === "binary"
        ? "This file contains binary or non-UTF-8 data. Review it in your local editor."
        : "This file is empty."}
    </p>
  );
}
