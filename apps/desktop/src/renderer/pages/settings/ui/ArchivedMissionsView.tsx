import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArchive } from "@pixilui/icons/react/archive";
import { useId, type ReactNode } from "react";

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

export function ArchivedTime({ date }: { date: string }) {
  const archived = new Date(date);

  return (
    <WithTooltip label={absoluteDate.format(archived)}>
      <time dateTime={date}>{relative(archived)}</time>
    </WithTooltip>
  );
}

export function ArchivedMissionsView({
  prune,
  selectionBar,
  children,
}: {
  prune?: ReactNode;
  selectionBar?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <SettingsSection
      title="Missions"
      description="Restore a mission to bring it back to the sidebar, or prune the old ones."
      action={prune}
    >
      {children ? (
        <div className="flex flex-col gap-3">
          {selectionBar}
          <SettingsCard render={<ul aria-label="Archived missions" />}>{children}</SettingsCard>
        </div>
      ) : (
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
      )}
    </SettingsSection>
  );
}

export function SelectionBarView({
  total,
  selected,
  pending,
  deleteAction,
  onSelectAll,
  onRestore,
  onClear,
}: {
  total: number;
  selected: number;
  pending: boolean;
  deleteAction: ReactNode;
  onSelectAll(checked: boolean): void;
  onRestore(): void;
  onClear(): void;
}) {
  const id = useId();

  return (
    <div className="flex min-h-8 flex-wrap items-center gap-3 px-4">
      <label htmlFor={id} className="flex items-center gap-3 text-body">
        <Checkbox
          id={id}
          checked={selected === total}
          indeterminate={selected > 0 && selected < total}
          disabled={pending}
          onCheckedChange={onSelectAll}
        />
        Select all
      </label>
      {selected > 0 && (
        <>
          <span className="flex-1 text-body text-muted-foreground" aria-live="polite">
            {selected} selected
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
            {deleteAction}
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onClear}>
              Clear
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function ArchivedMissionRowView({
  name,
  projectName,
  archived,
  running,
  selected,
  disabled,
  restoring,
  selectable,
  badges,
  moreActions,
  menuItems,
  onSelectedChange,
  onRestore,
  onDelete,
}: {
  name: string;
  projectName: string;
  archived: ReactNode;
  running: boolean;
  selected: boolean;
  disabled: boolean;
  restoring: boolean;
  selectable: boolean;
  badges?: ReactNode;
  moreActions?: ReactNode;
  menuItems: ReactNode;
  onSelectedChange(checked: boolean): void;
  onRestore(): void;
  onDelete(): void;
}) {
  const statusId = useId();

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div className="flex items-center pl-4 data-popup-open:bg-hover" />}
      >
        <Checkbox
          checked={selected}
          disabled={!selectable}
          aria-label={`Select ${name}`}
          onCheckedChange={onSelectedChange}
        />
        <div className="min-w-0 flex-1">
          <SettingsRow
            title={name}
            description={
              <>
                {projectName} · Archived {archived}
                {running && (
                  <span id={statusId}> · Still running. Stop it to delete it permanently.</span>
                )}
                {badges}
              </>
            }
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              loading={restoring}
              aria-label={`Restore ${name}`}
              onClick={() => onRestore()}
            >
              Restore
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={disabled || running}
              aria-label={`Delete ${name} permanently`}
              aria-describedby={running ? statusId : undefined}
              onClick={() => onDelete()}
            >
              Delete
            </Button>
            {moreActions}
          </SettingsRow>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{menuItems}</ContextMenuContent>
    </ContextMenu>
  );
}
