import { engineSupports, type EngineAccount } from "./engine-capabilities";
import type { ThreadMessage, ThreadProjection } from "./thread-projection";

export function rewindBlocker(
  account: EngineAccount | undefined,
  thread: { entries: ThreadProjection["entries"]; active: boolean; connected: boolean },
  message: Pick<ThreadMessage, "role" | "rootRunId" | "agentReply">,
): string | null {
  if (!engineSupports(account, "session.rewind")) return "This harness doesn't support rewinding";
  if (thread.active) return "Wait for the agent to finish or stop it to rewind";
  if (!thread.connected) return "Reconnect to the local service to rewind";

  if (message.agentReply) return "Rewind from the message that addressed this agent instead";

  const latestRunId = thread.entries.findLast((entry) => entry.kind === "message")?.rootRunId;

  return message.role === "assistant" && message.rootRunId === latestRunId
    ? "Nothing follows this response to rewind"
    : null;
}

export function forkBlocker(
  account: EngineAccount | undefined,
  thread: { active: boolean; connected: boolean },
): string | null {
  if (!engineSupports(account, "session.rewind")) return "This harness doesn't support forking";
  if (thread.active) return "Wait for the agent to finish or stop it to fork";
  if (!thread.connected) return "Reconnect to the local service to fork";

  return null;
}
