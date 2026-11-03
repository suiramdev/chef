import type { ConversationEvent } from "@chef/domain";
import { useMemo, useState, useSyncExternalStore } from "react";

import { projectThreadUsage, type ThreadUsageSummary } from "./thread-usage";

type ChatHistory = {
  events: ReadonlyArray<ConversationEvent>;
  loading: boolean;
  error: string | undefined;
};

export type ThreadChatUsage = {
  report(conversationId: string, history: ChatHistory): void;
  forget(conversationId: string): void;
  subscribe(listener: () => void): () => void;
  read(): ReadonlyArray<ChatHistory>;
};

export function useThreadChatUsage(): ThreadChatUsage {
  const [store] = useState<ThreadChatUsage>(() => {
    const histories = new Map<string, ChatHistory>();
    const listeners = new Set<() => void>();
    let current: ReadonlyArray<ChatHistory> = [];
    const changed = () => {
      current = [...histories.values()];

      for (const listener of listeners) listener();
    };

    return {
      report(conversationId, history) {
        histories.set(conversationId, history);
        changed();
      },
      forget(conversationId) {
        if (histories.delete(conversationId)) changed();
      },
      subscribe(listener) {
        listeners.add(listener);

        return () => listeners.delete(listener);
      },
      read: () => current,
    };
  });

  return store;
}

export function useThreadUsageTotal(store: ThreadChatUsage): {
  usage: ThreadUsageSummary;
  loading: boolean;
  error: string | undefined;
} {
  const histories = useSyncExternalStore(store.subscribe, store.read);
  const usage = useMemo(
    () => projectThreadUsage(histories.flatMap((history) => history.events)),
    [histories],
  );

  return {
    usage,
    loading: histories.length === 0 || histories.some((history) => history.loading),
    error: histories.find((history) => history.error)?.error,
  };
}
