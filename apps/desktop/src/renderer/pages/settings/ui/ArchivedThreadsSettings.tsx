import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import type { Thread } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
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

  if (view.status !== "ready") return null;
  const projectNames = new Map(view.snapshot.projects.map((project) => [project.id, project.name]));
  const busy = new Set([
    ...view.snapshot.activity.map((entry) => entry.threadId),
    ...view.snapshot.sessions.flatMap((session) =>
      session.kind === "terminal" && session.status === "running" ? [session.threadId] : [],
    ),
  ]);

  const archived = view.snapshot.threads
    .flatMap((thread) => (thread.archivedAt === null ? [] : [{ thread, at: thread.archivedAt }]))
    .sort((left, right) => right.at.localeCompare(left.at));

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
        <ul aria-label="Archived threads" className={settingsCard}>
          {archived.map(({ thread, at }) => (
            <li key={thread.id}>
              <ArchivedThreadRow
                thread={thread}
                archivedAt={at}
                projectName={projectNames.get(thread.projectId) ?? "Unknown project"}
                running={busy.has(thread.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </SettingsPage>
  );
}

function ArchivedThreadRow({
  thread,
  archivedAt,
  projectName,
  running,
}: {
  thread: Thread;
  archivedAt: string;
  projectName: string;
  running: boolean;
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
        disabled={pending}
        aria-label={`Restore ${thread.name}`}
        onClick={() => void restore()}
      >
        {pending && <Spinner />}Restore
      </Button>
      <Button
        type="button"
        variant="destructive"
        size="sm"
        disabled={pending || running}
        aria-label={`Delete ${thread.name} permanently`}
        aria-describedby={running ? statusId : undefined}
        onClick={() => setDeleting(true)}
      >
        Delete
      </Button>
      <DeleteThreadDialog thread={thread} open={deleting} onOpenChange={setDeleting} />
    </SettingsRow>
  );
}
