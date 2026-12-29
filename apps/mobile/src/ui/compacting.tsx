import type { EnvironmentView } from "../model/environments";
import { CompactingView } from "./compacting-view";

export function Compacting({
  environment,
  threadId,
}: {
  readonly environment: EnvironmentView;
  readonly threadId: string | null;
}) {
  if (
    threadId === null ||
    environment.state !== "connected" ||
    !environment.snapshot?.compactingThreadIds?.includes(threadId)
  )
    return null;

  return <CompactingView />;
}
