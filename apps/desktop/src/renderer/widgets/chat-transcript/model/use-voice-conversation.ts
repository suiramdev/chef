import { agentTrace } from "@chef/client-runtime/agent-trace";
import type { ThreadProjection } from "@chef/client-runtime/thread-projection";
import { useMemo } from "react";

import type { Reply, VoiceConversation } from "../../../shared/lib/voice";
import { chatBubbles } from "../lib/chat-bubbles";

export function useVoiceConversation({
  name,
  thread,
  active,
  say,
}: {
  name: string;
  thread: Pick<ThreadProjection, "entries" | "approvals">;
  active: boolean;
  say: VoiceConversation["say"];
}): VoiceConversation {
  const { entries, approvals } = thread;

  const { replies, activity } = useMemo(() => {
    const { bubbles, unanswered } = chatBubbles(entries);
    const latest = unanswered.at(-1);

    const replies = new Map<string, Reply>();

    for (const bubble of bubbles) {
      if (bubble.kind !== "message") continue;
      const { messageId, role, text, complete, sent, responseError } = bubble.message;

      if (role !== "assistant" || responseError || !(sent || (complete && !active))) continue;
      const before = replies.get(messageId);

      replies.set(messageId, {
        id: messageId,
        text: (before?.text ?? "") + text,
        complete: complete && before?.complete !== false,
      });
    }

    return {
      replies: [...replies.values()],
      activity: latest ? (agentTrace(latest).current?.title ?? null) : null,
    };
  }, [entries, active]);

  return {
    name,
    working: active,
    needsApproval: approvals.length > 0,
    activity: approvals.length > 0 ? "Waiting for your approval above" : activity,
    replies,
    say,
  };
}
