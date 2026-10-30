import { engineSupports, type EngineAccount } from "../../../shared/lib/engine-capabilities";
import type { ConversationMessage, ConversationProjection } from "./conversation-projection";

export function rewindBlocker(
  account: EngineAccount | undefined,
  conversation: { entries: ConversationProjection["entries"]; active: boolean; connected: boolean },
  message: Pick<ConversationMessage, "role" | "runId">,
): string | null {
  if (!engineSupports(account, "session.rewind")) return "This harness doesn't support rewinding";
  if (conversation.active) return "Wait for the agent to finish or stop it to rewind";
  if (!conversation.connected) return "Reconnect to the local service to rewind";

  const latestRunId = conversation.entries.findLast((entry) => entry.kind === "message")?.runId;

  return message.role === "assistant" && message.runId === latestRunId
    ? "Nothing follows this response to rewind"
    : null;
}
