import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Item, ItemGroup } from "@chef/ui/components/item";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "@chef/ui/components/toggle-group";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import type { KeyboardEvent, ReactNode } from "react";

const allHosts = "*";
const skeletonWidths = ["w-2/5", "w-3/5", "w-1/2", "w-2/3", "w-1/3", "w-3/4"];

const onEnter = (add: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  add();
};

export function RepositoryPickerView({
  source,
  onSourceChange,
  sources,
  error,
  children,
}: {
  source: string | undefined;
  onSourceChange(source: string | undefined): void;
  sources: ReactNode;
  error?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <ToggleGroup
        variant="outline"
        size="sm"
        wrap
        aria-label="Repository source"
        value={source === undefined ? [] : [source]}
        onValueChange={([chosen]) => onSourceChange(chosen)}
      >
        {sources}
      </ToggleGroup>

      <div className="min-h-64">
        {children}

        {error && (
          <p id="picker-error" role="alert" className="mt-2 text-body text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export function SignInCommandView({ children }: { children: ReactNode }) {
  return <code className="rounded bg-muted px-1 font-mono text-caption">{children}</code>;
}

export function MissingCliView({
  cli,
  serverName,
  signIn,
  onUseUrl,
}: {
  cli: string;
  serverName?: string;
  signIn: ReactNode;
  onUseUrl(): void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-control border border-dashed p-4 text-body leading-6">
      <p>
        Install {cli}
        {serverName !== undefined ? ` on ${serverName}` : ""} and sign in with {signIn} to browse
        your repositories. Chef reuses the CLI’s authentication and never stores a token.
      </p>
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={onUseUrl}>
        Add by URL instead
      </Button>
    </div>
  );
}

export function ForgeNoticeView({
  children,
  onRetry,
  onUseUrl,
}: {
  children: ReactNode;
  onRetry?(): void;
  onUseUrl(): void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-control border border-dashed p-4 text-body leading-6">
      <p>{children}</p>
      <div className="flex gap-2">
        {onRetry && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )}
        <Button type="button" variant={onRetry ? "ghost" : "outline"} size="sm" onClick={onUseUrl}>
          Add by URL instead
        </Button>
      </div>
    </div>
  );
}

export function ForgeRepositoriesView({
  forge,
  filter,
  onFilterChange,
  hostnames,
  host,
  onHostChange,
  children,
}: {
  forge: string;
  filter: string;
  onFilterChange(filter: string): void;
  hostnames: ReadonlyArray<string>;
  host: string | undefined;
  onHostChange(host: string | undefined): void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        aria-label={`Filter ${forge} repositories`}
        placeholder="Filter repositories"
        value={filter}
        onChange={(event) => onFilterChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      {hostnames.length > 1 && (
        <ToggleGroup
          size="sm"
          wrap
          aria-label={`${forge} hosts`}
          value={[host ?? allHosts]}
          onValueChange={([chosen]) => {
            if (chosen) onHostChange(chosen === allHosts ? undefined : chosen);
          }}
        >
          {[allHosts, ...hostnames].map((hostname) => (
            <ToggleGroupItem key={hostname} value={hostname}>
              {hostname === allHosts ? "All hosts" : hostname}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <div className="overflow-hidden rounded-control border">
        <ScrollArea className="flex max-h-72 flex-col">
          <div className="p-1">{children}</div>
        </ScrollArea>
      </div>
    </div>
  );
}

export function LoadingRepositoriesView({ label, rows = 6 }: { label: string; rows?: number }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      {skeletonWidths.slice(0, rows).map((width) => (
        <div key={width} className="flex h-9 items-center gap-2.5 px-2.5">
          <div className="size-5 animate-pulse rounded-sm bg-muted" />
          <div className={`h-3 animate-pulse rounded bg-muted ${width}`} />
        </div>
      ))}
    </div>
  );
}

export function LocalRepositoryView({
  path,
  onPathChange,
  onBrowse,
  onAdd,
}: {
  path: string;
  onPathChange(path: string): void;
  onBrowse(): void;
  onAdd(): void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Button type="button" variant="outline" onClick={onBrowse} className="w-full">
        <IconFolderOpen aria-hidden="true" />
        Choose a repository folder…
      </Button>
      <div className="flex gap-2">
        <Input
          aria-label="Repository path"
          aria-describedby="local-help"
          value={path}
          onChange={(event) => onPathChange(event.target.value)}
          onKeyDown={onEnter(onAdd)}
          placeholder="/path/to/repository"
          className="min-w-0"
        />
        <Button type="button" variant="outline" disabled={!path.trim()} onClick={onAdd}>
          Add
        </Button>
      </div>
      <p id="local-help" className="text-caption leading-5 text-muted-foreground">
        Existing checkouts stay where they are; Chef only references them.
      </p>
    </div>
  );
}

export function UrlRepositoryView({
  url,
  invalid,
  serverName,
  onUrlChange,
  onAdd,
}: {
  url: string;
  invalid: boolean;
  serverName?: string;
  onUrlChange(url: string): void;
  onAdd(): void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Input
          aria-label="Git URL"
          aria-describedby={invalid ? "picker-error" : "url-help"}
          aria-invalid={invalid}
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
          onKeyDown={onEnter(onAdd)}
          placeholder="git@github.com:team/api.git"
          className="min-w-0"
        />
        <Button type="button" variant="outline" disabled={!url.trim()} onClick={onAdd}>
          Add
        </Button>
      </div>
      <p id="url-help" className="text-caption leading-5 text-muted-foreground">
        {serverName !== undefined
          ? `HTTPS or SSH. ${serverName} clones it with its own Git authentication; never put a token in the URL.`
          : "HTTPS, SSH or a local path. Your usual Git authentication applies; never put a token in the URL."}
      </p>
    </div>
  );
}

export function HostRepositoriesView({
  hostname,
  grouped,
  account,
  children,
}: {
  hostname: string;
  grouped: boolean;
  account?: string;
  children: ReactNode;
}) {
  return (
    <div className="not-first:mt-1">
      {grouped && (
        <h3 className="flex min-w-0 items-baseline gap-1 px-2.5 pt-2 pb-1 text-caption text-muted-foreground">
          <span className="shrink-0 weight-semibold text-foreground">{hostname}</span>
          {account !== undefined && <span className="truncate">· {account}</span>}
        </h3>
      )}
      {children}
    </div>
  );
}

export function HostErrorView({
  message,
  onRetry,
  onUseUrl,
}: {
  message: string;
  onRetry(): void;
  onUseUrl(): void;
}) {
  return (
    <div className="flex flex-col gap-2 px-2.5 py-2">
      <p role="alert" className="text-body leading-6 text-destructive">
        {message}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onUseUrl}>
          Add by URL instead
        </Button>
      </div>
    </div>
  );
}

export function RepositoryListView({
  label,
  empty,
  hasMore,
  loadingMore,
  moreError,
  onLoadMore,
  children,
}: {
  label: string;
  empty?: string;
  hasMore: boolean;
  loadingMore: boolean;
  moreError?: string;
  onLoadMore(): void;
  children?: ReactNode;
}) {
  return (
    <>
      {empty !== undefined ? (
        <p className="px-2.5 py-2 text-body text-muted-foreground">{empty}</p>
      ) : (
        <ItemGroup aria-label={label}>{children}</ItemGroup>
      )}

      {hasMore && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={loadingMore}
          onClick={onLoadMore}
          className="w-full"
        >
          {loadingMore ? "Loading…" : "Load more repositories"}
        </Button>
      )}
      {moreError && (
        <p role="alert" className="px-2.5 py-1 text-body text-destructive">
          {moreError}
        </p>
      )}
    </>
  );
}

export function RepositoryRowView({
  icon,
  owner,
  name,
  state,
  onToggle,
}: {
  icon: ReactNode;
  owner: string;
  name: string;
  state: "available" | "picked" | "in-project";
  onToggle(): void;
}) {
  return (
    <div role="listitem">
      <Item
        size="xs"
        render={
          <button
            type="button"
            aria-pressed={state !== "available"}
            disabled={state === "in-project"}
            onClick={onToggle}
          />
        }
      >
        {icon}
        <span className="min-w-0 flex-1 truncate text-start">
          <span className="text-muted-foreground">{owner}/</span>
          {name}
        </span>
        {state === "in-project" ? (
          <span className="text-caption text-muted-foreground">In project</span>
        ) : (
          state === "picked" && <IconCheck aria-hidden="true" className="size-4" />
        )}
      </Item>
    </div>
  );
}
