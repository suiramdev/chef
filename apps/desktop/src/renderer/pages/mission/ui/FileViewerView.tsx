import { formatByteSize } from "@chef/client-runtime/format-bytes";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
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
        <h2 className="flex min-w-0 flex-1 items-baseline gap-2 text-sm" title={path}>
          <span className="max-w-full shrink-0 truncate font-medium">{name}</span>
          {folder && <span className="truncate text-xs text-muted-foreground">{folder}</span>}
        </h2>
        {size !== undefined && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {formatByteSize(size)}
          </span>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close file"
          title="Close file"
          onClick={onClose}
        >
          <IconClose aria-hidden="true" />
        </Button>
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
    <p
      role="status"
      className="p-4 text-sm transition-opacity delay-300 duration-150 starting:opacity-0 motion-reduce:transition-none"
    >
      <ThinkingShimmer>Opening file…</ThinkingShimmer>
    </p>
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
