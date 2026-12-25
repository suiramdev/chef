import { threadSuggestPrompts } from "@chef/domain";
import { useCallback, useEffect, useState } from "react";

import { desktop, useDesktopState } from "../../../shared/api";

type Suggestion = { answerId: string | null; prompt: string | null };

export function usePromptSuggestion(
  threadId: string | null,
  answerId: string | null,
  composerEmpty: boolean,
): { prompt: string | null; dismiss(): void } {
  const { view } = useDesktopState();
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const enabled = view.status === "ready" && threadSuggestPrompts(view.snapshot.threadSettings);
  const settled = suggestion?.answerId === answerId;

  useEffect(() => {
    if (!enabled || !composerEmpty || settled || threadId === null || answerId === null) return;
    let current = true;
    const settle = (prompt: string | null) => {
      if (current) setSuggestion({ answerId, prompt });
    };

    desktop.suggestPrompt(threadId).then(settle, () => settle(null));

    return () => {
      current = false;
    };
  }, [enabled, composerEmpty, settled, threadId, answerId]);

  const dismiss = useCallback(() => setSuggestion({ answerId, prompt: null }), [answerId]);

  return { prompt: enabled && settled ? (suggestion?.prompt ?? null) : null, dismiss };
}
