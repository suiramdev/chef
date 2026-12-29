import { Alert, AlertAction, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconFile } from "@pixilui/icons/react/file";
import type { ReactNode, Ref } from "react";

import { LineCounts } from "./item-parts";

export function ChangedFileView({
  path,
  additions,
  deletions,
  current = false,
  viewed = false,
  onShow,
}: {
  path: string;
  additions: number;
  deletions: number;
  current?: boolean;
  viewed?: boolean;
  onShow(): void;
}) {
  return (
    <li>
      <button
        type="button"
        title={path}
        aria-current={current || undefined}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm outline-none hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:bg-active"
        onClick={onShow}
      >
        <IconFile aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className={`min-w-0 flex-1 truncate ${viewed ? "text-muted-foreground" : ""}`}>
          {path.split("/").at(-1)}
        </span>
        <LineCounts additions={additions} deletions={deletions} />
      </button>
    </li>
  );
}

export function FilesTabView({
  ref,
  sectionsRef,
  busy,
  seen,
  total,
  error,
  changedFiles,
  truncated = false,
  url,
  forgeName,
  children,
  onRetry,
}: {
  ref?: Ref<HTMLDivElement>;
  sectionsRef?: Ref<HTMLDivElement>;
  busy: boolean;
  seen: number;
  total?: number;
  error?: string;
  changedFiles?: ReactNode;
  truncated?: boolean;
  url: string;
  forgeName: string;
  children?: ReactNode;
  onRetry(): void;
}) {
  const loaded = total !== undefined;

  return (
    <div ref={ref} aria-busy={busy} className="flex min-w-0 items-start gap-5">
      {loaded && changedFiles && (
        <nav
          aria-label="Changed files"
          className="sticky top-4 flex max-h-svh w-58 shrink-0 flex-col gap-2 overflow-y-auto"
        >
          <p role="status" className="px-2 text-xs text-muted-foreground tabular-nums">
            {`${seen} of ${total} viewed`}
          </p>
          <ul className="flex flex-col">{changedFiles}</ul>
        </nav>
      )}
      <div ref={sectionsRef} className="flex min-w-0 flex-1 flex-col gap-3">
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
        {loaded && !changedFiles && (
          <p role="status" className="text-xs text-muted-foreground tabular-nums">
            {`${seen} of ${total} viewed`}
          </p>
        )}
        {!loaded && busy && (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Loading the files…</span>
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        )}
        {total === 0 && <p className="text-sm text-muted-foreground">No changed files.</p>}
        {children}
        {truncated && (
          <p className="text-sm text-muted-foreground">
            {"Some files aren’t listed here. "}
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              {`See them all on ${forgeName}`}
            </a>
          </p>
        )}
      </div>
    </div>
  );
}
