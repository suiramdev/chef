import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconFold } from "@pixilui/icons/react/fold";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconUnfold } from "@pixilui/icons/react/unfold";
import type { ReactNode } from "react";

export function MissionChangesView({ children }: { children: ReactNode }) {
  return (
    <ScrollArea
      className="@container-size min-h-0 min-w-0 flex-1"
      viewportProps={{ role: "region", "aria-label": "Git changes" }}
    >
      <div className="relative flex min-h-full min-w-0 flex-col">{children}</div>
    </ScrollArea>
  );
}

export function NoWorkspaceChangesView() {
  return (
    <div className="flex flex-col gap-3 p-3">
      <h2 className="text-title weight-semibold">Git changes</h2>
      <p className="text-body text-muted-foreground">
        This mission has no prepared workspace. Git changes need a Repository workspace.
      </p>
    </div>
  );
}

export function OnlyWorkspaceView({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-1 flex-col p-3">{children}</div>;
}

export function WorkspaceTabsView({
  value,
  tabs,
  children,
  onValueChange,
}: {
  value: string | null;
  tabs: ReactNode;
  children: ReactNode;
  onValueChange(value: string | null): void;
}) {
  return (
    <Tabs value={value} onValueChange={onValueChange}>
      <div className="border-b px-3">
        <TabsList variant="line" aria-label="Workspaces">
          {tabs}
        </TabsList>
      </div>
      {children}
    </Tabs>
  );
}

export function WorkspaceTabView({
  value,
  name,
  count,
}: {
  value: string;
  name: string;
  count?: number;
}) {
  return (
    <TabsTrigger value={value}>
      {name}
      {count !== undefined && count > 0 && (
        <span className="text-caption tabular-nums text-muted-foreground">{count}</span>
      )}
    </TabsTrigger>
  );
}

export function WorkspaceTabPanelView({ value, children }: { value: string; children: ReactNode }) {
  return (
    <TabsContent value={value} keepMounted>
      <div className="px-3 pt-1 pb-3">{children}</div>
    </TabsContent>
  );
}

function ChangesPlaceholder() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-2">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex h-9 items-center gap-3 rounded-control border px-3">
          <span className="size-3 rounded-sm bg-muted" />
          <span className="h-2 w-1/3 rounded-sm bg-muted" />
          <span className="ml-auto h-2 w-12 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}

function WorkspaceHeading({ name }: { name: string | undefined }) {
  return <h2 className="sr-only">{name === undefined ? "Git changes" : `${name} changes`}</h2>;
}

export function OpeningChangesView({ name, error }: { name?: string; error?: string }) {
  return (
    <div aria-busy={!error} className="flex flex-col gap-4">
      <WorkspaceHeading name={name} />
      {error ? (
        <p role="alert" className="text-body text-destructive">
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

export function WorkspaceChangesView({
  name,
  busy,
  reading,
  loading,
  announcement,
  actionError,
  selectionError,
  footer,
  dialog,
  children,
}: {
  name?: string;
  busy: boolean;
  reading: boolean;
  loading: boolean;
  announcement: string;
  actionError?: string;
  selectionError?: string;
  footer?: ReactNode;
  dialog?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={name === undefined ? undefined : `${name} changes`}
      aria-busy={busy}
      className="flex min-w-0 flex-1 flex-col gap-4"
    >
      <WorkspaceHeading name={name} />
      <p role="status" className="sr-only">
        {reading && "Reading Git changes…"}
      </p>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {loading && <ChangesPlaceholder />}
      {actionError && (
        <p role="alert" className="text-body text-destructive">
          {actionError}
        </p>
      )}
      {selectionError && (
        <p role="alert" className="text-body text-destructive">
          {selectionError}
        </p>
      )}
      {children}
      {footer !== undefined && (
        <footer className="mt-auto flex flex-col gap-3 border-t bg-background pt-3 tall-pane:sticky tall-pane:bottom-0">
          {footer}
        </footer>
      )}
      {dialog}
    </section>
  );
}

export function ChangesErrorView({
  message,
  disabled,
  onRefresh,
}: {
  message: string;
  disabled: boolean;
  onRefresh(): void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p role="alert" className="text-body text-destructive">
        {message}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={disabled}
        onClick={onRefresh}
      >
        Refresh changes
      </Button>
    </div>
  );
}

export function NoChangesView() {
  return (
    <div className="rounded-control border border-dashed px-4 py-8 text-center">
      <p className="text-body weight-semibold">No changes in this workspace.</p>
      <p className="mt-1 text-caption text-muted-foreground">
        Edits made by you or the agent show up here.
      </p>
    </div>
  );
}

export function ChangedFilesView({
  many,
  canExpand,
  canCollapse,
  children,
  onExpandAll,
  onCollapseAll,
}: {
  many: boolean;
  canExpand: boolean;
  canCollapse: boolean;
  children: ReactNode;
  onExpandAll(): void;
  onCollapseAll(): void;
}) {
  return (
    <div role="group" aria-label="Changed files" className="flex flex-col gap-3">
      <h3 className="sr-only">Changes</h3>
      {many && (
        <div className="flex min-h-7 items-center gap-2">
          <div className="ml-auto flex items-center gap-0.5">
            <WithTooltip label="Expand all">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Expand all"
                disabled={!canExpand}
                onClick={onExpandAll}
              >
                <IconUnfold aria-hidden="true" />
              </Button>
            </WithTooltip>
            <WithTooltip label="Collapse all">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Collapse all"
                disabled={!canCollapse}
                onClick={onCollapseAll}
              >
                <IconFold aria-hidden="true" />
              </Button>
            </WithTooltip>
          </div>
        </div>
      )}
      {children}
    </div>
  );
}

export function ChangedFileGroupView({
  staged,
  count,
  readOnly = false,
  disabled = false,
  discardable = false,
  children,
  onStageAll,
  onUnstageAll,
  onDiscardAll,
}: {
  staged: boolean;
  count: number;
  readOnly?: boolean;
  disabled?: boolean;
  discardable?: boolean;
  children: ReactNode;
  onStageAll(): void;
  onUnstageAll(): void;
  onDiscardAll(): void;
}) {
  const title = staged ? "Staged" : "Working tree";

  return (
    <section aria-label={`${title} files`} className="flex flex-col gap-1.5">
      <div className="flex min-h-6 items-center gap-2">
        <h4 className="text-caption weight-semibold text-muted-foreground">{title}</h4>
        <span className="text-caption tabular-nums text-muted-foreground">{count}</span>
        {!readOnly && (
          <div className="ml-auto flex items-center gap-1">
            {staged ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                onClick={onUnstageAll}
              >
                Unstage all
              </Button>
            ) : (
              <>
                {discardable && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={disabled}
                    onClick={onDiscardAll}
                  >
                    Discard all
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={disabled}
                  onClick={onStageAll}
                >
                  Stage all
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <ul className="divide-y overflow-hidden rounded-control border">{children}</ul>
    </section>
  );
}

export function RefreshChangesView({
  disabled,
  onRefresh,
}: {
  disabled: boolean;
  onRefresh(): void;
}) {
  return (
    <WithTooltip label="Refresh changes">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Refresh changes"
        disabled={disabled}
        onClick={onRefresh}
      >
        <IconRegenerate aria-hidden="true" />
      </Button>
    </WithTooltip>
  );
}
