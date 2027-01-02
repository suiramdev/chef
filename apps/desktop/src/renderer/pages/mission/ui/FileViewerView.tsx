import { formatByteSize } from "@chef/client-runtime/format-bytes";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Skeleton } from "@chef/ui/components/skeleton";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconClose } from "@pixilui/icons/react/close";
import type { ReactNode } from "react";

export function FileViewerView({
  path,
  size,
  loading,
  children,
  onClose,
}: {
  path: string;
  size?: number;
  loading: boolean;
  children: ReactNode;
  onClose(): void;
}) {
  const separator = path.lastIndexOf("/");
  const name = path.slice(separator + 1);
  const folder = path.slice(0, Math.max(separator, 0));

  return (
    <section
      aria-label={`File ${path}`}
      aria-busy={loading}
      className="absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col bg-background"
    >
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <WithTooltip label={path} side="bottom" align="start">
          <h2 className="flex min-w-0 flex-1 items-baseline gap-2 text-body">
            <span className="max-w-full shrink-0 truncate weight-semibold">{name}</span>
            {folder && (
              <span className="truncate text-caption text-muted-foreground">{folder}</span>
            )}
          </h2>
        </WithTooltip>
        {size !== undefined && (
          <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
            {formatByteSize(size)}
          </span>
        )}
        <WithTooltip label="Close file">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close file"
            onClick={onClose}
          >
            <IconClose aria-hidden="true" />
          </Button>
        </WithTooltip>
      </header>
      {children}
    </section>
  );
}

export function FileErrorView({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Couldn't open this file</EmptyTitle>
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

export function FileLoadingView() {
  return (
    <div className="p-4 transition-opacity delay-300 duration-150 starting:opacity-0 motion-reduce:transition-none">
      <p role="status" className="sr-only">
        Opening file…
      </p>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-3/4" />
        <Skeleton className="h-3 w-2/5" />
      </div>
    </div>
  );
}

export function NoPreviewView({
  title,
  description,
  showInFolder,
  onShowInFolder,
}: {
  title: string;
  description: string;
  showInFolder?: string;
  onShowInFolder(): void;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {showInFolder && (
        <EmptyContent>
          <Button type="button" variant="outline" size="sm" onClick={onShowInFolder}>
            {showInFolder}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
