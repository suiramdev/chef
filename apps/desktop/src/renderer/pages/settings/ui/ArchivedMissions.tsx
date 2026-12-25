import { plural } from "@chef/client-runtime/plural";
import type { Mission } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Spinner } from "@chef/ui/components/spinner";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconUndo } from "@pixilui/icons/react/undo";
import { useId, useState } from "react";
import { toast } from "sonner";

import { DeleteMissionDialog } from "../../../features/delete-mission";
import { desktop, useBusyMissionIds, useDesktopState, userMessage } from "../../../shared/api";
import { DeleteArchivedMissions } from "./DeleteArchivedMissions";
import { PruneArchivedMissions } from "./PruneArchivedMissions";
import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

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

export function ArchivedMissionsSection() {
  const { view } = useDesktopState();
  const [selection, setSelection] = useState<ReadonlySet<Mission["id"]>>(new Set());
  const [pending, setPending] = useState(false);
  const busy = useBusyMissionIds();

  if (view.status !== "ready") return null;
  const projectNames = new Map(view.snapshot.projects.map((project) => [project.id, project.name]));
  const archived = view.snapshot.missions
    .flatMap((mission) =>
      mission.archivedAt === null ? [] : [{ mission, at: mission.archivedAt }],
    )
    .sort((left, right) => right.at.localeCompare(left.at));

  const selected = archived.flatMap(({ mission }) => (selection.has(mission.id) ? [mission] : []));

  if (selected.length !== selection.size)
    setSelection(new Set(selected.map((mission) => mission.id)));

  function toggle(missionId: Mission["id"], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);

      if (checked) next.add(missionId);
      else next.delete(missionId);

      return next;
    });
  }

  async function restore() {
    const [first, ...rest] = selected.map((mission) => mission.id);

    if (first === undefined || pending) return;
    setPending(true);

    try {
      await desktop.request({ type: "restore-archived-missions", missionIds: [first, ...rest] });
      setSelection(new Set());
      toast.success(`${plural(selected.length, "mission")} restored`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsSection
      title="Missions"
      description="Restore a mission to bring it back to the sidebar, or prune the old ones."
      action={
        archived.length > 0 && (
          <PruneArchivedMissions missions={archived.map(({ mission }) => mission)} />
        )
      }
    >
      {archived.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="stack">
              <IconArchive />
            </EmptyMedia>
            <EmptyTitle>No archived missions</EmptyTitle>
            <EmptyDescription>
              Missions you archive from the sidebar appear here until you restore them.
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
              setSelection(new Set(checked ? archived.map(({ mission }) => mission.id) : []))
            }
            onRestore={() => void restore()}
            onPendingChange={setPending}
            onClear={() => setSelection(new Set())}
          />
          <SettingsCard render={<ul aria-label="Archived missions" />}>
            {archived.map(({ mission, at }) => (
              <li key={mission.id}>
                <ArchivedMissionRow
                  mission={mission}
                  archivedAt={at}
                  projectName={
                    mission.projectId === null
                      ? "No project"
                      : (projectNames.get(mission.projectId) ?? "Unknown project")
                  }
                  running={busy.has(mission.id)}
                  selected={selection.has(mission.id)}
                  disabled={pending}
                  onSelectedChange={(checked) => toggle(mission.id, checked)}
                />
              </li>
            ))}
          </SettingsCard>
        </div>
      )}
    </SettingsSection>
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
  selected: ReadonlyArray<Mission>;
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
            <DeleteArchivedMissions
              missions={selected}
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

function ArchivedMissionRow({
  mission,
  archivedAt,
  projectName,
  running,
  selected,
  disabled,
  onSelectedChange,
}: {
  mission: Mission;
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
      await desktop.request({
        type: "set-mission-archived",
        missionId: mission.id,
        archived: false,
      });

      toast.success(`“${mission.name}” restored`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          render={<div className="flex items-center pl-4 data-popup-open:bg-hover" />}
        >
          <Checkbox
            checked={selected}
            disabled={disabled}
            aria-label={`Select ${mission.name}`}
            onCheckedChange={onSelectedChange}
          />
          <div className="min-w-0 flex-1">
            <SettingsRow
              title={mission.name}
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
                aria-label={`Restore ${mission.name}`}
                onClick={() => void restore()}
              >
                {pending && <Spinner />}Restore
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={pending || disabled || running}
                aria-label={`Delete ${mission.name} permanently`}
                aria-describedby={running ? statusId : undefined}
                onClick={() => setDeleting(true)}
              >
                Delete
              </Button>
            </SettingsRow>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem disabled={pending || disabled} onClick={() => void restore()}>
            <IconUndo aria-hidden="true" />
            Restore
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            variant="destructive"
            disabled={pending || disabled || running}
            onClick={() => setDeleting(true)}
          >
            <IconDelete aria-hidden="true" />
            Delete permanently
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <DeleteMissionDialog mission={mission} open={deleting} onOpenChange={setDeleting} />
    </>
  );
}
