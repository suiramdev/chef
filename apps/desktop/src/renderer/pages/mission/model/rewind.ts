import { engineSupports, type EngineAccount } from "../../../shared/lib/engine-capabilities";
import type { ThreadMessage, ThreadProjection } from "./thread-projection";

export function rewindBlocker(
  account: EngineAccount | undefined,
  thread: { entries: ThreadProjection["entries"]; active: boolean; connected: boolean },
  message: Pick<ThreadMessage, "role" | "runId">,
): string | null {
  if (!engineSupports(account, "session.rewind")) return "This harness doesn't support rewinding";
  if (thread.active) return "Wait for the agent to finish or stop it to rewind";
  if (!thread.connected) return "Reconnect to the local service to rewind";

  const latestRunId = thread.entries.findLast((entry) => entry.kind === "message")?.runId;

  return message.role === "assistant" && message.runId === latestRunId
    ? "Nothing follows this response to rewind"
    : null;
}
