import { agentChangeLabel } from "@chef/domain";

import { diffLines } from "../model/diff";
import type { EnvironmentView } from "../model/environments";
import { useRemote, useSend } from "../model/remote";
import { allows } from "../model/use-environments";
import { Button } from "../ui/controls";
import { DiffLines } from "../ui/diff-lines";
import { Loading, Problem } from "../ui/feedback";
import { Note } from "../ui/list";
import { Sheet } from "../ui/sheet";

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
    <Sheet
      open={changeId !== null}
      title={change ? agentChangeLabel(change) : "What the agent learned"}
      onClose={onClose}
      footer={
        change && !undone && allows(environment, "admin") ? (
          <Button
            label="Undo"
            icon="undo"
            tone="secondary"
            busy={busy}
            onPress={() =>
              void send({ type: "undo-agent-change", changeId: change.id }, "agent-change").then(
                () => remote.refresh(),
              )
            }
          />
        ) : undefined
      }
    >
      {change ? (
        <>
          <DiffLines lines={diffLines(change.before ?? "", change.after ?? "")} />
          <Note>{undone ? "This change was undone." : change.summary}</Note>
        </>
      ) : remote.error ? (
        <Problem message={remote.error} onRetry={() => void remote.refresh()} />
      ) : (
        <Loading label="Loading the change" />
      )}
    </Sheet>
  );
}
