import { threadSuggestPrompts } from "@chef/domain";
import { useCallback, useEffect, useState } from "react";

import { environments, type EnvironmentView } from "./environments";
import { allows } from "./use-environments";
import type { ThreadState } from "./use-thread";

type Suggestion = { readonly answerId: string; readonly prompt: string | null };

export function usePromptSuggestion(
  environment: EnvironmentView | null,
  threadId: string | null,
  thread: Pick<ThreadState, "status" | "loading" | "error" | "entries">,
  composerEmpty: boolean,
): { readonly prompt: string | null; readonly dismiss: () => void } {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const snapshot = environment?.snapshot ?? null;
  const key = environment?.key;
  const last = thread.entries.findLast((entry) => entry.kind === "message");

  const answerId =
    threadId !== null &&
    environment?.state === "connected" &&
    allows(environment, "operate") &&
    snapshot !== null &&
    threadSuggestPrompts(snapshot.threadSettings) &&
    !snapshot.heldMessages.some((held) => held.threadId === threadId) &&
    thread.status === "completed" &&
    !thread.loading &&
    thread.error === null &&
    last?.role === "assistant"
      ? last.messageId
      : null;

  const settled = suggestion !== null && suggestion.answerId === answerId;

  useEffect(() => {
    if (!key || threadId === null || answerId === null || !composerEmpty || settled) return;
    let current = true;
    const settle = (prompt: string | null) => {
      if (current) setSuggestion({ answerId, prompt });
    };

    environments
      .call(key, { type: "suggest-prompt", threadId }, "prompt-suggested", 75_000)
      .then(({ prompt }) => settle(prompt))
      .catch(() => settle(null));

    return () => {
      current = false;
    };
  }, [answerId, composerEmpty, key, settled, threadId]);

  const dismiss = useCallback(() => {
    if (answerId !== null) setSuggestion({ answerId, prompt: null });
  }, [answerId]);

  return { prompt: composerEmpty && settled ? suggestion.prompt : null, dismiss };
}
