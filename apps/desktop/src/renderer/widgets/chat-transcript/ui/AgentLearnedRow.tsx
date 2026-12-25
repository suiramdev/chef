import type { AgentLearned } from "@chef/client-runtime/thread-projection";
import { type AgentChange, agentChangeLabel } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Spinner } from "@chef/ui/components/spinner";
import type { DiffFileInput, FileDiffOptions } from "@pierre/diffs";
import { MultiFileDiff } from "@pierre/diffs/react";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconBulletList } from "@pixilui/icons/react/bullet-list";
import { IconEducation } from "@pixilui/icons/react/education";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconUndo } from "@pixilui/icons/react/undo";
import { useTheme } from "next-themes";
import { memo, useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

type Load =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; change: AgentChange };

const icons = { rule: IconBulletList, memory: IconAiBrain, skill: IconEducation };

function fileName(change: Pick<AgentChange, "kind" | "target">): string {
  if (change.kind === "rule") return "Instructions";
  if (change.kind === "skill") return `skills/${change.target ?? "skill"}/SKILL.md`;

  return `memory/${change.target ?? "memory.md"}`;
}

const lines = (text: string) => (text === "" || text.endsWith("\n") ? text : `${text}\n`);

function ChangeDiff({ change }: { change: AgentChange }) {
  const { resolvedTheme } = useTheme();
  const files = useMemo<DiffFileInput>(() => {
    const name = fileName(change);
    const oldFile = { name, contents: lines(change.before ?? "") };
    const newFile = { name, contents: lines(change.after ?? "") };

    if (change.before === null) return { oldFile: null, newFile };
    if (change.after === null) return { oldFile, newFile: null };

    return { oldFile, newFile };
  }, [change]);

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
    <div className="overflow-hidden rounded-lg border">
      <MultiFileDiff {...files} options={options} />
    </div>
  );
}

export const AgentLearnedRow = memo(function AgentLearnedRow({ entry }: { entry: AgentLearned }) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const [undoing, setUndoing] = useState(false);
  const Icon = icons[entry.change.kind];
  const label = agentChangeLabel(entry.change);

  const fetchChange = useCallback(async () => {
    setLoad({ status: "loading" });

    try {
      setLoad({ status: "ready", change: await desktop.agentChange(entry.changeId) });
    } catch (failure) {
      setLoad({ status: "error", message: userMessage(failure) });
    }
  }, [entry.changeId]);

  const toggle = (next: boolean) => {
    setOpen(next);

    if (next && load.status !== "ready" && load.status !== "loading") void fetchChange();
  };

  const undo = async () => {
    setUndoing(true);

    try {
      setLoad({ status: "ready", change: await desktop.undoAgentChange(entry.changeId) });
    } catch (failure) {
      toast.error("Couldn’t undo this change", { description: userMessage(failure) });
    } finally {
      setUndoing(false);
    }
  };

  const undone = entry.undone || (load.status === "ready" && load.change.undoneAt !== null);

  return (
    <Collapsible open={open} onOpenChange={toggle} data-slot="agent-learned">
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <CollapsibleTrigger
          render={
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          }
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          <span className="shrink-0 font-medium text-foreground">{label}</span>
          <span className={`min-w-0 truncate ${undone ? "line-through" : ""}`}>
            {entry.change.summary}
          </span>
          <IconForward aria-hidden="true" className="size-4 shrink-0" />
        </CollapsibleTrigger>
        {undone && (
          <Badge variant="outline" className="shrink-0">
            Undone
          </Badge>
        )}
      </div>
      <CollapsibleContent>
        <div className="mt-2 space-y-2 ps-6">
          {load.status === "loading" || load.status === "idle" ? (
            <div aria-busy="true" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              Loading the change…
            </div>
          ) : load.status === "error" ? (
            <div role="alert" className="flex items-center gap-2 text-sm text-muted-foreground">
              {load.message}
              <Button type="button" variant="outline" size="sm" onClick={() => void fetchChange()}>
                Try again
              </Button>
            </div>
          ) : (
            <>
              <ChangeDiff change={load.change} />
              {!undone && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={undoing}
                  onClick={() => void undo()}
                >
                  {undoing ? <Spinner /> : <IconUndo aria-hidden="true" />}
                  Undo
                </Button>
              )}
            </>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
});
