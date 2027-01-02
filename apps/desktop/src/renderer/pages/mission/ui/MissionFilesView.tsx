import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Speck } from "@chef/ui/components/speck";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import type { KeyboardEvent, ReactNode, Ref } from "react";

export function NoWorkspaceFilesView() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No files yet</EmptyTitle>
        <EmptyDescription>
          This mission has no prepared workspace. Files need a Repository workspace.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function MissionFilesView({
  workspace,
  onRefresh,
  children,
}: {
  workspace: ReactNode;
  onRefresh(): void;
  children: ReactNode;
}) {
  return (
    <section aria-label="File explorer" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-10 shrink-0 items-center justify-between gap-2 px-3">
        {workspace}
        <WithTooltip label="Refresh files">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh files"
            onClick={onRefresh}
          >
            <IconRegenerate aria-hidden="true" />
          </Button>
        </WithTooltip>
      </header>
      {children}
    </section>
  );
}

export function WorkspaceNameView({ name }: { name: string }) {
  return <h2 className="truncate text-subtitle weight-semibold">{name}</h2>;
}

export function WorkspacePickerView({
  value,
  name,
  children,
  onValueChange,
}: {
  value: string;
  name: string;
  children: ReactNode;
  onValueChange(value: string): void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next: string | null) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label="Workspace for Files">
        <SelectValue>{name}</SelectValue>
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

export function WorkspaceOptionView({ value, name }: { value: string; name: string }) {
  return <SelectItem value={value}>{name}</SelectItem>;
}

export function FilesLoadingView() {
  return (
    <div className="px-3">
      <p role="status" className="sr-only">
        Loading files…
      </p>
      <div aria-hidden="true" className="flex flex-col">
        {["w-24", "w-32", "w-20", "w-28", "w-36"].map((width) => (
          <div key={width} className="flex h-7 items-center gap-1.5">
            <Skeleton className="size-4 shrink-0" />
            <Skeleton className={`h-3 ${width}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function FilesErrorView({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Couldn't list the files</EmptyTitle>
        <EmptyDescription role="alert">{message}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function NoFilesView() {
  return <p className="px-3 py-2 text-body text-muted-foreground">This workspace is empty.</p>;
}

export function FileTreeView({
  label,
  children,
  onKeyDown,
}: {
  label: string;
  children: ReactNode;
  onKeyDown(event: KeyboardEvent): void;
}) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div role="tree" aria-label={label} onKeyDown={onKeyDown} className="px-1.5 pb-2">
        {children}
      </div>
    </ScrollArea>
  );
}

export function FileTreeRowView({
  ref,
  path,
  name,
  kind,
  level,
  position,
  siblings,
  expanded = false,
  loading = false,
  selected = false,
  tabStop = false,
  unsaved = false,
  note,
  onActivate,
  onFocus,
}: {
  ref?: Ref<HTMLDivElement>;
  path: string;
  name: string;
  kind: "file" | "folder";
  level: number;
  position: number;
  siblings: number;
  expanded?: boolean;
  loading?: boolean;
  selected?: boolean;
  tabStop?: boolean;
  unsaved?: boolean;
  note?: string;
  onActivate(): void;
  onFocus(): void;
}) {
  return (
    <>
      <WithTooltip side="left" label={unsaved ? `${path} · Unsaved changes` : path}>
        <div
          ref={ref}
          role="treeitem"
          aria-label={unsaved ? `${name}, unsaved changes` : name}
          aria-level={level}
          aria-posinset={position}
          aria-setsize={siblings}
          aria-expanded={kind === "folder" ? expanded : undefined}
          aria-selected={selected}
          aria-busy={loading}
          tabIndex={tabStop ? 0 : -1}
          onClick={onActivate}
          onFocus={onFocus}
          className="flex h-7 min-w-0 cursor-default items-center gap-1.5 rounded-control px-1.5 text-body outline-none select-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-active"
        >
          <Indent level={level} />
          <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
            {loading ? (
              <Speck state="busy" />
            ) : kind === "folder" ? (
              <IconForward aria-hidden="true" className="size-3.5" />
            ) : null}
          </span>
          <RowIcon kind={kind} expanded={expanded} />
          <span className="min-w-0 truncate">{name}</span>
          {unsaved && (
            <span
              aria-hidden="true"
              className="mr-1 ml-auto size-1.5 shrink-0 rounded-full bg-foreground"
            />
          )}
        </div>
      </WithTooltip>
      {note !== undefined && (
        <p className="flex min-h-7 min-w-0 items-center gap-1.5 px-1.5 text-caption text-muted-foreground">
          <Indent level={level + 1} />
          <span className="size-3.5 shrink-0" />
          <span className="min-w-0">{note}</span>
        </p>
      )}
    </>
  );
}

function RowIcon({ kind, expanded }: { kind: "file" | "folder"; expanded: boolean }) {
  const Icon = kind === "file" ? IconFile : expanded ? IconFolderOpen : IconKnowledge;

  return <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />;
}

function Indent({ level }: { level: number }) {
  return Array.from({ length: level - 1 }, (_, depth) => (
    <span key={depth} aria-hidden="true" className="ml-1.5 w-1.5 shrink-0 self-stretch border-l" />
  ));
}
