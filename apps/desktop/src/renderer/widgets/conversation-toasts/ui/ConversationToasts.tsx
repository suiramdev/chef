import type { PlanLimit } from "@chef/client-runtime/plan-limit";
import type { ConnectionLoss } from "@chef/client-runtime/thread-projection";
import { type ReactNode, useEffect, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { ConnectionLostToast } from "./ConnectionLostToast";
import { ConversationToastsView } from "./ConversationToastsView";
import { PlanLimitToast } from "./PlanLimitToast";

export function ConversationToasts({
  threadId,
  limit,
  limitAction,
  connectionLoss,
  onContinue,
  onDismissed,
  children,
}: {
  threadId: string;
  limit: PlanLimit | undefined;
  limitAction: ReactNode;
  connectionLoss: ConnectionLoss | null;
  onContinue: () => Promise<void>;
  onDismissed: () => void;
  children?: ReactNode;
}) {
  const { view, connectionLost } = useDesktopState();
  const compacting =
    !connectionLost &&
    view.status === "ready" &&
    view.snapshot.compactingThreadIds?.includes(threadId);

  const [dismissedThreadId, setDismissedThreadId] = useState<string>();

  useEffect(() => {
    if (!compacting) setDismissedThreadId(undefined);
  }, [compacting]);

  return (
    <ConversationToastsView
      key={threadId}
      connectionLost={
        connectionLoss && (
          <ConnectionLostToast
            key="connection-lost"
            loss={connectionLoss}
            disabled={connectionLost}
            onContinue={onContinue}
          />
        )
      }
      limit={
        limit &&
        !connectionLost && (
          <PlanLimitToast key="plan-limit" text={limit.text} action={limitAction} />
        )
      }
      compacting={Boolean(compacting) && dismissedThreadId !== threadId}
      onDismiss={() => {
        setDismissedThreadId(threadId);
        onDismissed();
      }}
    >
      {children}
    </ConversationToastsView>
  );
}
