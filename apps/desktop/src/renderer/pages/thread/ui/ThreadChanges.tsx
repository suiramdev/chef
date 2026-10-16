import { IconArrowRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRight";
import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconDifferenceModified } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDifferenceModified";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import { IconMinusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMinusMedium";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconSquareBehindSquare1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSquareBehindSquare1";
import type {
  ChangedFile,
  DiffSession,
  Project,
  Thread,
  WorkspaceChanges as WorkspaceChangesData,
  WorkspaceFileDiff,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { FileDiffViewer } from "./FileDiffViewer";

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

function fileKey(file: { path: string; staged: boolean }) {
  return `${file.staged}:${file.path}`;
}

type WorkspaceLabel = { name: string; branch: string | null };

function ChangesPlaceholder() {
  return (
    <div aria-hidden="true" className="space-y-2">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex h-9 items-center gap-3 rounded-lg border px-3">
          <span className="size-3 rounded-sm bg-muted" />
          <span className="h-2 w-1/3 rounded-sm bg-muted" />
          <span className="ml-auto h-2 w-12 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}

export function ThreadChanges({
  thread,
  project,
  sessions,
  selected,
  onSelect,
}: {
  thread: Thread;
  project: Project;
  sessions: ReadonlyArray<DiffSession>;
  selected: string | null;
  onSelect(repositoryId: string): void;
}) {
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const active = thread.workspaces.some((workspace) => workspace.repositoryId === selected)
    ? selected
    : (thread.workspaces[0]?.repositoryId ?? null);

  const workspaceChanges = (workspace: Thread["workspaces"][number], label?: WorkspaceLabel) => (
    <WorkspaceChanges
      key={`${thread.id}:${workspace.repositoryId}`}
      threadId={thread.id}
      repositoryId={workspace.repositoryId}
      label={label}
      session={sessions.find((item) => item.repositoryId === workspace.repositoryId)}
      onCount={(count) =>
        setCounts((current) =>
          current[workspace.repositoryId] === count
            ? current
            : { ...current, [workspace.repositoryId]: count },
        )
      }
    />
  );

  return (
    <section
      aria-label="Git changes"
      tabIndex={0}
      className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:outline-ring"
    >
      {thread.workspaces.length === 0 ? (
        <div className="space-y-3 p-3">
          <h2 className="text-base font-semibold">Git changes</h2>
          <p className="text-sm text-muted-foreground">
            This thread has no prepared workspace. Git changes need a Repository workspace.
          </p>
        </div>
      ) : thread.workspaces.length === 1 ? (
        <div className="p-3">{workspaceChanges(thread.workspaces[0]!)}</div>
      ) : (
        <Tabs
          value={active}
          onValueChange={(value) => {
            const workspace = thread.workspaces.find((item) => item.repositoryId === value);

            if (workspace) onSelect(workspace.repositoryId);
          }}
        >
          <div className="border-b px-3">
            <TabsList variant="line" aria-label="Workspaces">
              {thread.workspaces.map((workspace) => {
                const count = counts[workspace.repositoryId];

                return (
                  <TabsTrigger key={workspace.repositoryId} value={workspace.repositoryId}>
                    {project.repositories.find(
                      (repository) => repository.id === workspace.repositoryId,
                    )?.name ?? "Repository unavailable"}
                    {count !== undefined && count > 0 && (
                      <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
                    )}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>
          {thread.workspaces.map((workspace) => (
            <TabsContent key={workspace.repositoryId} value={workspace.repositoryId} keepMounted>
              <div className="px-3 pt-1 pb-3">
                {workspaceChanges(workspace, {
                  name:
                    project.repositories.find(
                      (repository) => repository.id === workspace.repositoryId,
                    )?.name ?? "Repository unavailable",
                  branch: workspace.branch,
                })}
              </div>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </section>
  );
}

function WorkspaceHeading({
  label,
  children,
}: {
  label: WorkspaceLabel | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <h2 className={label ? "sr-only" : "text-sm font-semibold"}>
        {label ? `${label.name} changes` : "Git changes"}
      </h2>
      {label?.branch && (
        <span className="flex min-w-0 items-center gap-1 font-mono text-xs text-muted-foreground">
          <IconBranch aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{label.branch}</span>
        </span>
      )}
      {children}
    </div>
  );
}

function WorkspaceChanges({
  threadId,
  repositoryId,
  label,
  session,
  onCount,
}: {
  threadId: string;
  repositoryId: string;
  label: WorkspaceLabel | undefined;
  session?: DiffSession;
  onCount(count: number): void;
}) {
  const [error, setError] = useState<string>();
  const exists = session !== undefined;

  useEffect(() => {
    if (exists) return;
    let current = true;
    void desktop.request({ type: "open-diff", threadId, repositoryId }).catch((cause) => {
      if (current) setError(userMessage(cause));
    });

    return () => {
      current = false;
    };
  }, [threadId, repositoryId, exists]);

  if (session)
    return (
      <WorkspaceChangesView key={session.id} session={session} label={label} onCount={onCount} />
    );

  return (
    <div aria-busy={!error} className="space-y-4">
      <WorkspaceHeading label={label} />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        <>
          <p role="status" className="sr-only">
            Opening changes…
          </p>
          <ChangesPlaceholder />
        </>
      )}
    </div>
  );
}

function WorkspaceChangesView({
  session,
  label,
  onCount,
}: {
  session: DiffSession;
  label: WorkspaceLabel | undefined;
  onCount(count: number): void;
}) {
  const { threadId, repositoryId } = session;
  const [refresh, setRefresh] = useState(0);
  const [reading, setReading] = useState(true);
  const [selectionError, setSelectionError] = useState<string>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>();
  const [initialSelection] = useState(session.file);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; files: WorkspaceChangesData["files"] }
    | { status: "error"; message: string }
  >({ status: "loading" });

  useEffect(() => {
    let current = true;
    setReading(true);
    setSelectionError(undefined);
    void desktop.workspaceChanges(threadId, repositoryId).then(
      (changes) => {
        if (!current) return;
        setExpanded((previous) => {
          if (previous) {
            return new Set(changes.files.map(fileKey).filter((key) => previous.has(key)));
          }

          const initial =
            changes.files.find(
              (file) =>
                file.path === initialSelection?.path && file.staged === initialSelection.staged,
            ) ?? changes.files[0];

          return new Set(initial ? [fileKey(initial)] : []);
        });

        setState({ status: "ready", files: changes.files });
        setReading(false);
      },
      (cause) => {
        if (current) {
          setState({ status: "error", message: userMessage(cause) });
          setReading(false);
        }
      },
    );

    return () => {
      current = false;
    };
  }, [threadId, repositoryId, refresh, initialSelection]);

  function toggle(file: ChangedFile, open: boolean) {
    setExpanded((previous) => {
      const next = new Set(previous);

      if (open) next.add(fileKey(file));
      else next.delete(fileKey(file));

      return next;
    });

    if (!open) return;
    setSelectionError(undefined);
    void desktop
      .request({
        type: "select-diff-file",
        sessionId: session.id,
        file: { path: file.path, staged: file.staged },
      })
      .catch((cause) => setSelectionError(userMessage(cause)));
  }

  const files = state.status === "ready" ? state.files : [];
  const allExpanded = files.length > 0 && files.every((file) => expanded?.has(fileKey(file)));
  const anyExpanded = files.some((file) => expanded?.has(fileKey(file)));

  const count = state.status === "ready" ? files.length : undefined;

  useEffect(() => {
    if (count !== undefined) onCount(count);
  }, [count, onCount]);

  return (
    <section
      aria-label={label ? `${label.name} changes` : undefined}
      aria-busy={reading}
      className="min-w-0 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <WorkspaceHeading label={label}>
          {count !== undefined && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {count} {count === 1 ? "change" : "changes"}
            </span>
          )}
        </WorkspaceHeading>
        <div className="flex items-center gap-1">
          {files.length > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={reading || allExpanded}
                onClick={() => setExpanded(new Set(files.map(fileKey)))}
              >
                Expand all
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={reading || !anyExpanded}
                onClick={() => setExpanded(new Set())}
              >
                Collapse all
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh changes"
            title="Refresh changes"
            disabled={reading}
            onClick={() => setRefresh((value) => value + 1)}
          >
            <IconArrowRotateClockwise aria-hidden="true" />
          </Button>
        </div>
      </div>
      {reading && (
        <p role="status" className="sr-only">
          Reading Git changes…
        </p>
      )}
      {state.status === "loading" && <ChangesPlaceholder />}
      {selectionError && (
        <p role="alert" className="text-sm text-destructive">
          {selectionError}
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
      {state.status === "ready" &&
        (files.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="text-sm font-medium">No changes in this workspace.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Refresh after editing to review your changes here.
            </p>
          </div>
        ) : (
          <div aria-label="Changed files" className="space-y-5">
            {[true, false].map((staged) => {
              const group = files.filter((file) => file.staged === staged);

              if (group.length === 0) return null;
              const label = staged ? "Staged" : "Working tree";

              return (
                <section key={label} aria-label={`${label} files`} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {group.length}
                    </span>
                  </div>
                  <ul className="space-y-2">
                    {group.map((file) => (
                      <ChangedFileRow
                        key={fileKey(file)}
                        threadId={threadId}
                        repositoryId={repositoryId}
                        file={file}
                        open={expanded?.has(fileKey(file)) ?? false}
                        refresh={refresh}
                        onOpenChange={(value) => toggle(file, value)}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        ))}
    </section>
  );
}

function ChangedFileRow({
  threadId,
  repositoryId,
  file,
  open,
  refresh,
  onOpenChange,
}: {
  threadId: string;
  repositoryId: string;
  file: WorkspaceChangesData["files"][number];
  open: boolean;
  refresh: number;
  onOpenChange: (open: boolean) => void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; diff: WorkspaceFileDiff }
    | { status: "error"; message: string }
  >({ status: "loading" });

  const [reading, setReading] = useState(false);
  const loadedRefresh = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open || loadedRefresh.current === refresh) return;
    let current = true;
    setReading(true);
    void desktop.workspaceFileDiff(threadId, repositoryId, file.path, file.staged).then(
      (diff) => {
        if (!current) return;
        loadedRefresh.current = refresh;
        setState({ status: "ready", diff });
        setReading(false);
      },
      (cause) => {
        if (!current) return;
        loadedRefresh.current = refresh;
        setState({ status: "error", message: userMessage(cause) });
        setReading(false);
      },
    );

    return () => {
      current = false;
    };
  }, [threadId, repositoryId, file.path, file.staged, open, refresh]);

  const separator = file.path.lastIndexOf("/");
  const directory = file.path.slice(0, separator + 1);
  const name = file.path.slice(separator + 1);
  const { Icon, label, color } = fileStatuses[file.status];
  const countsLabel = file.lineChanges
    ? `${file.lineChanges.additions} added lines, ${file.lineChanges.deletions} removed lines`
    : "Line counts unavailable";

  return (
    <li className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <CollapsibleTrigger
          aria-label={`${file.path} — ${file.staged ? "Staged" : "Working tree"}`}
          title={file.path}
          render={
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
          }
        >
          <IconChevronRight
            aria-hidden="true"
            className={`size-4 shrink-0 text-muted-foreground ${open ? "rotate-90" : ""}`}
          />
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="truncate">{name}</span>
            {directory && (
              <span className="truncate text-xs font-normal text-muted-foreground">
                {directory}
              </span>
            )}
          </span>
          <span
            role="img"
            aria-label={countsLabel}
            title={countsLabel}
            className="flex shrink-0 items-center gap-2 text-xs font-normal tabular-nums"
          >
            {file.lineChanges ? (
              <>
                <span className="text-diff-added-foreground">+{file.lineChanges.additions}</span>
                <span className="text-diff-removed-foreground">−{file.lineChanges.deletions}</span>
              </>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </span>
          <span role="img" aria-label={label} title={label} className={`shrink-0 ${color}`}>
            <Icon aria-hidden="true" className="size-4" />
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {open && (
            <section
              aria-label="File diff"
              aria-busy={reading}
              className="min-w-0 space-y-2 border-t"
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
