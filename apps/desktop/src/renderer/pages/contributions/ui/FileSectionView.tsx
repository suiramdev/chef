import { Checkbox } from "@chef/ui/components/checkbox";
import { Label } from "@chef/ui/components/label";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconForward } from "@pixilui/icons/react/forward";
import { useId, type ReactNode, type Ref } from "react";

import { LineCounts } from "./item-parts";

export function UnchangedFileView({
  renamed,
  originalPath,
}: {
  renamed: boolean;
  originalPath: string | null;
}) {
  return (
    <p className="px-4 py-3 text-body text-muted-foreground">
      {renamed
        ? `Renamed from ${originalPath ?? "another path"} without other changes.`
        : "No content changes."}
    </p>
  );
}

export function LargeFileView({ url, forgeName }: { url: string; forgeName: string }) {
  return (
    <p className="px-4 py-3 text-body text-muted-foreground">
      {"This file is too large to show here. "}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="weight-semibold text-foreground underline underline-offset-4"
      >
        {`Open it on ${forgeName}`}
      </a>
    </p>
  );
}

export function FileLoadingView() {
  return <Skeleton className="m-4 h-24" />;
}

export function FileSectionView({
  ref,
  id,
  path,
  originalPath,
  additions,
  deletions,
  open,
  viewed,
  linePicker,
  children,
  onOpenChange,
  onViewedChange,
}: {
  ref?: Ref<HTMLElement>;
  id: string;
  path: string;
  originalPath: string | null;
  additions: number;
  deletions: number;
  open: boolean;
  viewed: boolean;
  linePicker?: ReactNode;
  children: ReactNode;
  onOpenChange(open: boolean): void;
  onViewedChange(viewed: boolean): void;
}) {
  const checkbox = useId();

  return (
    <section
      ref={ref}
      id={id}
      aria-label={path}
      className="min-w-0 scroll-mt-4 overflow-hidden rounded-container border"
    >
      <header className="flex min-w-0 items-center gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          data-file-toggle
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-control py-1 text-start focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => onOpenChange(!open)}
        >
          <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-mono text-caption">
            {originalPath && originalPath !== path && (
              <span className="text-muted-foreground">{`${originalPath} → `}</span>
            )}
            {path}
          </span>
          <LineCounts additions={additions} deletions={deletions} />
        </button>
        {linePicker}
        <span className="flex shrink-0 items-center gap-2 ps-1">
          <Checkbox
            id={checkbox}
            checked={viewed}
            aria-label={`Viewed ${path}`}
            onCheckedChange={onViewedChange}
          />
          <Label htmlFor={checkbox}>Viewed</Label>
        </span>
      </header>
      {open && <div className="min-w-0 border-t">{children}</div>}
    </section>
  );
}
