import type { AiFindingSeverity } from "@chef/domain";
import { Alert, AlertAction, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Skeleton } from "@chef/ui/components/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@chef/ui/components/toggle-group";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconFile } from "@pixilui/icons/react/file";
import type { ReactNode, Ref } from "react";

import { LineCounts } from "./item-parts";

export function ChangedFileView({
  path,
  additions,
  deletions,
  current = false,
  viewed = false,
  children,
  onShow,
}: {
  path: string;
  additions: number;
  deletions: number;
  current?: boolean;
  viewed?: boolean;
  children?: ReactNode;
  onShow(): void;
}) {
  return (
    <li>
      <WithTooltip side="right" label={<span className="min-w-0 wrap-anywhere">{path}</span>}>
        <button
          type="button"
          aria-current={current || undefined}
          className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-start text-body hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:bg-active"
          onClick={onShow}
        >
          <IconFile aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className={`min-w-0 flex-1 truncate ${viewed ? "text-muted-foreground" : ""}`}>
            {path.split("/").at(-1)}
          </span>
          <LineCounts additions={additions} deletions={deletions} />
        </button>
      </WithTooltip>
      {children && <ul className="flex flex-col pb-1">{children}</ul>}
    </li>
  );
}

const dots: Record<AiFindingSeverity, string> = {
  blocker: "bg-destructive",
  major: "bg-warning",
  minor: "bg-muted-foreground",
};

export function FindingLinkView({
  severity,
  title,
  onShow,
}: {
  severity: AiFindingSeverity;
  title: string;
  onShow(): void;
}) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-control py-1 ps-3 pe-2 text-start text-caption text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={onShow}
      >
        <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dots[severity]}`} />
        <span className="truncate">
          <span className="sr-only">{`${severity} finding: `}</span>
          {title}
        </span>
      </button>
    </li>
  );
}

export type FilesMode = "all" | "guide";

export function FilesModeView({
  mode,
  onModeChange,
}: {
  mode: FilesMode;
  onModeChange(mode: FilesMode): void;
}) {
  return (
    <ToggleGroup
      size="sm"
      aria-label="How to read the changes"
      className="shrink-0"
      value={[mode]}
      onValueChange={([chosen]) => {
        if (chosen === "all" || chosen === "guide") onModeChange(chosen);
      }}
    >
      <ToggleGroupItem value="all">All files</ToggleGroupItem>
      <ToggleGroupItem value="guide">Guide</ToggleGroupItem>
    </ToggleGroup>
  );
}

export function FilesTabView({
  ref,
  sectionsRef,
  busy,
  mode,
  listLabel,
  caption,
  list,
  menu,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  sectionsRef?: Ref<HTMLDivElement>;
  busy: boolean;
  mode: ReactNode;
  listLabel: string;
  caption?: string;
  list?: ReactNode;
  menu?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div ref={ref} aria-busy={busy} className="flex min-w-0 items-start gap-5">
      {list && (
        <div className="sticky top-4 flex max-h-svh w-58 shrink-0 flex-col gap-3">
          {mode}
          <nav aria-label={listLabel} className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            {caption && (
              <p
                aria-hidden="true"
                className="px-2 text-caption text-muted-foreground tabular-nums"
              >
                {caption}
              </p>
            )}
            <ul className="flex flex-col">{list}</ul>
          </nav>
        </div>
      )}
      <div ref={sectionsRef} className="flex min-w-0 flex-1 flex-col gap-3">
        {!list && (
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {mode}
            {menu}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function AllFilesView({
  busy,
  seen,
  total,
  error,
  listed,
  truncated = false,
  url,
  forgeName,
  children,
  onRetry,
}: {
  busy: boolean;
  seen: number;
  total?: number;
  error?: string;
  listed: boolean;
  truncated?: boolean;
  url: string;
  forgeName: string;
  children?: ReactNode;
  onRetry(): void;
}) {
  const loaded = total !== undefined;

  return (
    <>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            {loaded
              ? "Couldn’t refresh the files. Showing the last ones."
              : `Couldn’t load the files. ${error}`}
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      )}
      <p
        role="status"
        className={
          loaded && !listed ? "text-caption text-muted-foreground tabular-nums" : "sr-only"
        }
      >
        {loaded ? `${seen} of ${total} viewed` : busy ? "Loading the files…" : ""}
      </p>
      {!loaded && busy && (
        <>
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </>
      )}
      {total === 0 && <p className="text-body text-muted-foreground">No changed files.</p>}
      {children}
      {truncated && (
        <p className="text-body text-muted-foreground">
          {"Some files aren’t listed here. "}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="weight-semibold text-foreground underline underline-offset-4"
          >
            {`See them all on ${forgeName}`}
          </a>
        </p>
      )}
    </>
  );
}
