import type { AgentLearned } from "@chef/client-runtime/thread-projection";
import { type AgentChange, agentChangeLabel } from "@chef/domain";
import { memo, useCallback, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import {
  AgentLearnedErrorView,
  AgentLearnedLoadingView,
  AgentLearnedRowView,
  AgentLearnedUndoView,
  ChangeDiffView,
} from "./AgentLearnedRowView";

type Load =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; change: AgentChange };

function fileName(change: Pick<AgentChange, "kind" | "target">): string {
  if (change.kind === "rule") return "Instructions";
  if (change.kind === "skill") return `skills/${change.target ?? "skill"}/SKILL.md`;

  return `memory/${change.target ?? "memory.md"}`;
}

export const AgentLearnedRow = memo(function AgentLearnedRow({ entry }: { entry: AgentLearned }) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const [undoing, setUndoing] = useState(false);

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
    <AgentLearnedRowView
      kind={entry.change.kind}
      label={agentChangeLabel(entry.change)}
      summary={entry.change.summary}
      undone={undone}
      open={open}
      onOpenChange={toggle}
    >
      {load.status === "loading" || load.status === "idle" ? (
        <AgentLearnedLoadingView />
      ) : load.status === "error" ? (
        <AgentLearnedErrorView message={load.message} onRetry={() => void fetchChange()} />
      ) : (
        <>
          <ChangeDiffView
            name={fileName(load.change)}
            before={load.change.before}
            after={load.change.after}
          />
          {!undone && <AgentLearnedUndoView undoing={undoing} onUndo={() => void undo()} />}
        </>
      )}
    </AgentLearnedRowView>
  );
});
