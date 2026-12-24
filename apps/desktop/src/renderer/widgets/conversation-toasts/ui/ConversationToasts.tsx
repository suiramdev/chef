import { ComposerToast, ComposerToasts } from "@chef/ui/components/composer";
import { Spinner } from "@chef/ui/components/spinner";
import type { ReactNode } from "react";

import type { PlanLimit } from "../../../entities/agent-model";
import { useDesktopState } from "../../../shared/api";
import { PlanLimitToast } from "./PlanLimitToast";

export function ConversationToasts({
  threadId,
  limit,
  limitAction,
}: {
  threadId: string;
  limit: PlanLimit | undefined;
  limitAction: ReactNode;
}) {
  const { view, connectionLost } = useDesktopState();
  const compacting =
    !connectionLost &&
    view.status === "ready" &&
    view.snapshot.compactingThreadIds?.includes(threadId);

  return (
    <ComposerToasts key={threadId} className="mx-6">
      {limit && !connectionLost && (
        <PlanLimitToast key="plan-limit" limit={limit} action={limitAction} />
      )}
      {compacting && (
        <ComposerToast
          key="compaction"
          icon={<Spinner role={undefined} aria-label={undefined} />}
          title="Compacting the conversation…"
        />
      )}
    </ComposerToasts>
  );
}
