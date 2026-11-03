import type { ThreadEvent } from "@chef/domain";
import { useMemo, useState, useSyncExternalStore } from "react";

import { projectTaskUsage, type TaskUsageSummary } from "./task-usage";

type ChatHistory = {
  events: ReadonlyArray<ThreadEvent>;
  loading: boolean;
  error: string | undefined;
};

export type TaskThreadUsage = {
  report(threadId: string, history: ChatHistory): void;
  forget(threadId: string): void;
  subscribe(listener: () => void): () => void;
  read(): ReadonlyArray<ChatHistory>;
};

export function useTaskThreadUsage(): TaskThreadUsage {
  const [store] = useState<TaskThreadUsage>(() => {
    const histories = new Map<string, ChatHistory>();
    const listeners = new Set<() => void>();
    let current: ReadonlyArray<ChatHistory> = [];
    const changed = () => {
      current = [...histories.values()];

      for (const listener of listeners) listener();
    };

    return {
      report(threadId, history) {
        histories.set(threadId, history);
        changed();
      },
      forget(threadId) {
        if (histories.delete(threadId)) changed();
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

export function useTaskUsageTotal(store: TaskThreadUsage): {
  usage: TaskUsageSummary;
  loading: boolean;
  error: string | undefined;
} {
  const histories = useSyncExternalStore(store.subscribe, store.read);
  const usage = useMemo(
    () => projectTaskUsage(histories.flatMap((history) => history.events)),
    [histories],
  );

  return {
    usage,
    loading: histories.length === 0 || histories.some((history) => history.loading),
    error: histories.find((history) => history.error)?.error,
  };
}
