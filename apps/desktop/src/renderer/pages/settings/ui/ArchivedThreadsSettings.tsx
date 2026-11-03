import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import type { Thread } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useState } from "react";
import { toast } from "sonner";

import { DeleteThreadDialog } from "../../../features/delete-thread";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { plural, useBusyThreadIds } from "./archived-threads";
import { DeleteArchivedThreads } from "./DeleteArchivedThreads";
import { PruneArchivedThreads } from "./PruneArchivedThreads";
import { SettingsPage, settingsCard, SettingsRow } from "./SettingsLayout";

const absoluteDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

const units = [
  ["year", 365 * 24 * 60 * 60_000],
  ["month", 30 * 24 * 60 * 60_000],
  ["week", 7 * 24 * 60 * 60_000],
  ["day", 24 * 60 * 60_000],
  ["hour", 60 * 60_000],
  ["minute", 60_000],
] as const;

function relative(date: Date) {
  const elapsed = date.getTime() - Date.now();
  const [unit, size] = units.find(([, size]) => Math.abs(elapsed) >= size) ?? ["minute", 60_000];

  return relativeTime.format(Math.round(elapsed / size), unit);
}

export function ArchivedThreadsSettings() {
  const { view } = useDesktopState();
  const [selection, setSelection] = useState<ReadonlySet<Thread["id"]>>(new Set());
  const [pending, setPending] = useState(false);
  const busy = useBusyThreadIds();

  if (view.status !== "ready") return null;
  const projectNames = new Map(view.snapshot.projects.map((project) => [project.id, project.name]));
  const archived = view.snapshot.threads
    .flatMap((thread) => (thread.archivedAt === null ? [] : [{ thread, at: thread.archivedAt }]))
    .sort((left, right) => right.at.localeCompare(left.at));

  const selected = archived.flatMap(({ thread }) => (selection.has(thread.id) ? [thread] : []));

  if (selected.length !== selection.size)
    setSelection(new Set(selected.map((thread) => thread.id)));

  function toggle(threadId: Thread["id"], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);

      if (checked) next.add(threadId);
      else next.delete(threadId);

      return next;
    });
  }

  async function restore() {
    const [first, ...rest] = selected.map((thread) => thread.id);

    if (first === undefined || pending) return;
    setPending(true);

    try {
      await desktop.request({ type: "restore-archived-threads", threadIds: [first, ...rest] });
      setSelection(new Set());
      toast.success(`${plural(selected.length, "thread")} restored`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsPage
      title="Archived threads"
      description="Archived threads are hidden from the sidebar. Restore one to bring it back."
      actions={
        archived.length > 0 && (
          <PruneArchivedThreads threads={archived.map(({ thread }) => thread)} />
        )
      }
    >
      {archived.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="stack">
              <IconArchive />
            </EmptyMedia>
            <EmptyTitle>No archived threads</EmptyTitle>
            <EmptyDescription>
              Threads you archive from the sidebar appear here until you restore them.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          <SelectionBar
            total={archived.length}
            selected={selected}
            pending={pending}
            onSelectAll={(checked) =>
              setSelection(new Set(checked ? archived.map(({ thread }) => thread.id) : []))
            }
            onRestore={() => void restore()}
            onPendingChange={setPending}
            onClear={() => setSelection(new Set())}
          />
          <ul aria-label="Archived threads" className={settingsCard}>
            {archived.map(({ thread, at }) => (
              <li key={thread.id}>
                <ArchivedThreadRow
                  thread={thread}
                  archivedAt={at}
                  projectName={projectNames.get(thread.projectId) ?? "Unknown project"}
                  running={busy.has(thread.id)}
                  selected={selection.has(thread.id)}
                  disabled={pending}
                  onSelectedChange={(checked) => toggle(thread.id, checked)}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </SettingsPage>
  );
}

function SelectionBar({
  total,
  selected,
  pending,
  onSelectAll,
  onRestore,
  onPendingChange,
  onClear,
}: {
  total: number;
  selected: ReadonlyArray<Thread>;
  pending: boolean;
  onSelectAll: (checked: boolean) => void;
  onRestore: () => void;
  onPendingChange: (pending: boolean) => void;
  onClear: () => void;
}) {
  const id = useId();

  return (
    <div className="flex min-h-8 flex-wrap items-center gap-3 px-4">
      <label htmlFor={id} className="flex items-center gap-3 text-sm">
        <Checkbox
          id={id}
          checked={selected.length === total}
          indeterminate={selected.length > 0 && selected.length < total}
          disabled={pending}
          onCheckedChange={onSelectAll}
        />
        Select all
      </label>
      {selected.length > 0 && (
        <>
          <span className="flex-1 text-sm text-muted-foreground" aria-live="polite">
            {selected.length} selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={onRestore}
            >
              Restore
            </Button>
            <DeleteArchivedThreads
              threads={selected}
              disabled={pending}
              pending={pending}
              onPendingChange={onPendingChange}
              onDeleted={onClear}
            />
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onClear}>
              Clear
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function ArchivedThreadRow({
  thread,
  archivedAt,
  projectName,
  running,
  selected,
  disabled,
  onSelectedChange,
}: {
  thread: Thread;
  archivedAt: string;
  projectName: string;
  running: boolean;
  selected: boolean;
  disabled: boolean;
  onSelectedChange: (checked: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const date = new Date(archivedAt);
  const statusId = useId();

  async function restore() {
    setPending(true);

    try {
      await desktop.request({ type: "set-thread-archived", threadId: thread.id, archived: false });
      toast.success(`“${thread.name}” restored`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center pl-4">
      <Checkbox
        checked={selected}
        disabled={disabled}
        aria-label={`Select ${thread.name}`}
        onCheckedChange={onSelectedChange}
      />
      <div className="min-w-0 flex-1">
        <SettingsRow
          title={thread.name}
          description={
            <>
              {projectName} · Archived{" "}
              <time dateTime={archivedAt} title={absoluteDate.format(date)}>
                {relative(date)}
              </time>
              {running && (
                <span id={statusId}> · Still running. Stop it to delete it permanently.</span>
              )}
            </>
          }
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending || disabled}
            aria-label={`Restore ${thread.name}`}
            onClick={() => void restore()}
          >
            {pending && <Spinner />}Restore
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={pending || disabled || running}
            aria-label={`Delete ${thread.name} permanently`}
            aria-describedby={running ? statusId : undefined}
            onClick={() => setDeleting(true)}
          >
            Delete
          </Button>
          <DeleteThreadDialog thread={thread} open={deleting} onOpenChange={setDeleting} />
        </SettingsRow>
      </div>
    </div>
  );
}
