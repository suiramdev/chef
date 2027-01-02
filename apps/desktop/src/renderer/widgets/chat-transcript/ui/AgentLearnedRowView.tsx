import type { AgentChange } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Skeleton } from "@chef/ui/components/skeleton";
import type { DiffFileInput, FileDiffOptions } from "@pierre/diffs";
import { MultiFileDiff } from "@pierre/diffs/react";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconBulletList } from "@pixilui/icons/react/bullet-list";
import { IconEducation } from "@pixilui/icons/react/education";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconUndo } from "@pixilui/icons/react/undo";
import { useTheme } from "next-themes";
import { useMemo, type ReactNode } from "react";

const icons = { rule: IconBulletList, memory: IconAiBrain, skill: IconEducation };

const lines = (text: string) => (text === "" || text.endsWith("\n") ? text : `${text}\n`);

export function ChangeDiffView({
  name,
  before,
  after,
}: {
  name: string;
  before: string | null;
  after: string | null;
}) {
  const { resolvedTheme } = useTheme();
  const files = useMemo<DiffFileInput>(() => {
    const oldFile = { name, contents: lines(before ?? "") };
    const newFile = { name, contents: lines(after ?? "") };

    if (before === null) return { oldFile: null, newFile };
    if (after === null) return { oldFile, newFile: null };

    return { oldFile, newFile };
  }, [name, before, after]);

  const options = useMemo(
    () =>
      ({
        theme: { dark: "pierre-dark", light: "pierre-light" },
        themeType: resolvedTheme === "dark" ? "dark" : "light",
        diffStyle: "unified",
        diffIndicators: "classic",
        overflow: "wrap",
      }) satisfies FileDiffOptions<undefined, undefined>,
    [resolvedTheme],
  );

  return (
    <div className="overflow-hidden rounded-control border">
      <MultiFileDiff {...files} options={options} />
    </div>
  );
}

export function AgentLearnedLoadingView() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading the change…</span>
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export function AgentLearnedErrorView({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <div role="alert" className="flex items-center gap-2 text-body text-muted-foreground">
      {message}
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function AgentLearnedUndoView({ undoing, onUndo }: { undoing: boolean; onUndo(): void }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="self-start"
      loading={undoing}
      onClick={onUndo}
    >
      <IconUndo aria-hidden="true" />
      Undo
    </Button>
  );
}

export function AgentLearnedRowView({
  kind,
  label,
  summary,
  undone,
  open,
  onOpenChange,
  children,
}: {
  kind: AgentChange["kind"];
  label: string;
  summary: string;
  undone: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  const Icon = icons[kind];

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} data-slot="agent-learned">
      <div className="flex min-w-0 items-center gap-2 text-body text-muted-foreground">
        <CollapsibleTrigger
          render={
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          }
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          <span className="shrink-0 weight-semibold text-foreground">{label}</span>
          <span className={`min-w-0 truncate ${undone ? "line-through" : ""}`}>{summary}</span>
          <IconForward aria-hidden="true" className="size-4 shrink-0" />
        </CollapsibleTrigger>
        {undone && (
          <Badge variant="outline" className="shrink-0">
            Undone
          </Badge>
        )}
      </div>
      <CollapsibleContent>
        <div className="mt-2 flex flex-col gap-2 ps-6">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
