import { IconArrowRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRight";
import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconDifferenceModified } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDifferenceModified";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import { IconMinusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMinusMedium";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconSquareBehindSquare1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSquareBehindSquare1";
import type {
  ChangedFile,
  WorkspaceChanges as WorkspaceChangesData,
  WorkspaceFileDiff,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { FileDiffViewer } from "./FileDiffViewer";

export type FileChange = WorkspaceChangesData["files"][number];

const fileStatuses: Record<
  ChangedFile["status"],
  { label: string; Icon: typeof IconPlusMedium; color: string }
> = {
  added: { label: "Added", Icon: IconPlusMedium, color: "text-diff-added-foreground" },
  modified: {
    label: "Modified",
    Icon: IconDifferenceModified,
    color: "text-diff-modified-foreground",
  },
  deleted: { label: "Deleted", Icon: IconMinusMedium, color: "text-diff-removed-foreground" },
  renamed: { label: "Renamed", Icon: IconArrowRight, color: "text-diff-moved-foreground" },
  copied: { label: "Copied", Icon: IconSquareBehindSquare1, color: "text-diff-moved-foreground" },
  untracked: { label: "Untracked", Icon: IconCircleDotted, color: "text-diff-added-foreground" },
  conflicted: { label: "Conflicted", Icon: IconExclamationTriangle, color: "text-destructive" },
};

export function fileKey(file: { path: string; staged: boolean }) {
  return `${file.staged}:${file.path}`;
}

export function ChangedFileRow({
  threadId,
  repositoryId,
  file,
  open,
  version,
  busy,
  disabled,
  onOpenChange,
  onStage,
  onUnstage,
  onDiscard,
}: {
  threadId: string;
  repositoryId: string;
  file: FileChange;
  open: boolean;
  version: number;
  busy: boolean;
  disabled: boolean;
  onOpenChange(open: boolean): void;
  onStage(): void;
  onUnstage(): void;
  onDiscard(): void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; diff: WorkspaceFileDiff }
    | { status: "error"; message: string }
  >({ status: "loading" });

  const [reading, setReading] = useState(false);
  const loadedVersion = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open || loadedVersion.current === version) return;
    let current = true;
    setReading(true);
    void desktop.workspaceFileDiff(threadId, repositoryId, file.path, file.staged).then(
      (diff) => {
        if (!current) return;
        loadedVersion.current = version;
        setState({ status: "ready", diff });
        setReading(false);
      },
      (cause) => {
        if (!current) return;
        loadedVersion.current = version;
        setState({ status: "error", message: userMessage(cause) });
        setReading(false);
      },
    );

    return () => {
      current = false;
    };
  }, [threadId, repositoryId, file.path, file.staged, open, version]);

  const separator = file.path.lastIndexOf("/");
  const directory = file.path.slice(0, separator + 1);
  const name = file.path.slice(separator + 1);
  const { Icon, label, color } = fileStatuses[file.status];
  const countsLabel = file.lineChanges
    ? `${file.lineChanges.additions} added lines, ${file.lineChanges.deletions} removed lines`
    : "Line counts unavailable";

  return (
    <li className="group/row min-w-0">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex min-w-0 items-center hover:bg-accent/60 has-focus-visible:bg-accent/60">
          <CollapsibleTrigger
            aria-label={`${file.path} — ${file.staged ? "Staged" : "Working tree"}`}
            title={file.path}
            render={
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-1 pl-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
          >
            <IconChevronRight
              aria-hidden="true"
              className={`size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            />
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
              {file.lineChanges ? (
                <>
                  <span className="text-diff-added-foreground">+{file.lineChanges.additions}</span>
                  <span className="text-diff-removed-foreground">
                    −{file.lineChanges.deletions}
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </span>
          </CollapsibleTrigger>
          <div
            className={`flex shrink-0 items-center transition-opacity duration-100 ease-out motion-reduce:transition-none ${busy ? "" : "pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100"}`}
          >
            {busy ? (
              <span className="flex size-6 items-center justify-center">
                <Spinner aria-hidden="true" />
              </span>
            ) : file.staged ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Unstage ${file.path}`}
                title="Unstage"
                disabled={disabled}
                onClick={onUnstage}
              >
                <IconMinusMedium aria-hidden="true" />
              </Button>
            ) : (
              <>
                {file.status !== "conflicted" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Discard changes to ${file.path}`}
                    title={file.status === "untracked" ? "Delete file" : "Discard changes"}
                    disabled={disabled}
                    onClick={onDiscard}
                  >
                    <IconArrowRotateCounterClockwise aria-hidden="true" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={
                    file.status === "conflicted"
                      ? `Mark ${file.path} as resolved`
                      : `Stage ${file.path}`
                  }
                  title={file.status === "conflicted" ? "Mark as resolved" : "Stage"}
                  disabled={disabled}
                  onClick={onStage}
                >
                  <IconPlusMedium aria-hidden="true" />
                </Button>
              </>
            )}
          </div>
          <span
            role="img"
            aria-label={label}
            title={label}
            className={`flex w-7 shrink-0 justify-center ${color}`}
          >
            <Icon aria-hidden="true" className="size-3.5" />
          </span>
        </div>
        <CollapsibleContent>
          {open && (
            <section
              aria-label="File diff"
              aria-busy={reading}
              className="min-w-0 space-y-2 border-t bg-card"
            >
              {file.originalPath && (
                <p className="px-3 pt-3 text-xs break-all text-muted-foreground">
                  {file.originalPath} → {file.path}
                </p>
              )}
              <p className="sr-only">
                {file.staged
                  ? "Staged changes: HEAD → index"
                  : "Working tree changes: index → file"}
              </p>
              {reading && (
                <p role="status" className="sr-only">
                  Reading file diff…
                </p>
              )}
              {state.status === "loading" && (
                <div aria-hidden="true" className="space-y-3 px-3 py-4">
                  <div className="h-2 w-2/3 rounded-sm bg-muted" />
                  <div className="h-2 w-1/2 rounded-sm bg-muted" />
                  <div className="h-2 w-3/4 rounded-sm bg-muted" />
                </div>
              )}
              {state.status === "error" && (
                <p role="alert" className="px-3 py-4 text-sm text-destructive">
                  {state.message}
                </p>
              )}
              {state.status === "ready" &&
                (state.diff.original === null || state.diff.modified === null ? (
                  <p className="px-3 py-4 text-sm text-muted-foreground">
                    This file contains binary or non-UTF-8 data. Review it in your local editor.
                  </p>
                ) : state.diff.original === "" && state.diff.modified === "" ? (
                  <p className="px-3 py-4 text-sm text-muted-foreground">This file is empty.</p>
                ) : (
                  <FileDiffViewer
                    file={state.diff.file}
                    original={state.diff.original}
                    modified={state.diff.modified}
                  />
                ))}
            </section>
          )}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
