import { agentChangeLabel } from "@chef/domain";

import { diffLines } from "../model/diff";
import type { EnvironmentView } from "../model/environments";
import { useRemote, useSend } from "../model/remote";
import { allows } from "../model/use-environments";
import { DiffLines } from "../ui/diff-lines";
import { LearnedChangeView } from "./learned-change-view";

export function LearnedChange({
  environment,
  changeId,
  onClose,
}: {
  readonly environment: EnvironmentView;
  readonly changeId: string | null;
  readonly onClose: () => void;
}) {
  const remote = useRemote(
    environment.key,
    changeId ? { type: "agent-change", changeId } : null,
    "agent-change",
  );

  const { busy, send } = useSend(environment.key);
  const change = remote.value?.change;
  const undone = change ? change.undoneAt !== null : false;

  return (
    <LearnedChangeView
      open={changeId !== null}
      title={change ? agentChangeLabel(change) : undefined}
      note={undone ? "This change was undone." : change?.summary}
      error={remote.error}
      busy={busy}
      onUndo={
        change && !undone && allows(environment, "admin")
          ? () =>
              void send({ type: "undo-agent-change", changeId: change.id }, "agent-change").then(
                () => remote.refresh(),
              )
          : undefined
      }
      onRetry={() => void remote.refresh()}
      onClose={onClose}
    >
      {change ? <DiffLines lines={diffLines(change.before ?? "", change.after ?? "")} /> : null}
    </LearnedChangeView>
  );
}
