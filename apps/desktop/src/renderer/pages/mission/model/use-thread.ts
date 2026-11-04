import type { ThreadEvent } from "@chef/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { projectThread, type ThreadProjection } from "./thread-projection";

export function useThread(missionId: string, threadId: string): ThreadState {
  const [events, setEvents] = useState<ReadonlyArray<ThreadEvent>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [generation, setGeneration] = useState(0);
  const retry = useCallback(() => setGeneration((value) => value + 1), []);
  const historySurvivingHiddenTab = useRef<History>(undefined);

  useEffect(() => {
    let active = true;
    let reading = false;
    let readAgain = false;
    const pending = new Map<number, ThreadEvent>();
    const kept = historySurvivingHiddenTab.current;
    const state: History =
      kept?.threadId === threadId && kept.generation === generation
        ? kept
        : { threadId, generation, cursor: 0, committed: [] };

    if (state !== kept) {
      historySurvivingHiddenTab.current = state;
      setEvents([]);
      setLoading(true);
      setError(undefined);
    }

    const committed = state.committed;
    let cursor = state.cursor;

    function flush() {
      let changed = false;

      while (pending.has(cursor + 1)) {
        cursor++;
        const event = pending.get(cursor);

        if (event) committed.push(event);
        pending.delete(cursor);
        changed = true;
      }

      state.cursor = cursor;

      if (active && changed) setEvents([...committed]);
    }

    async function replay() {
      if (!active) return;
      if (reading) {
        readAgain = true;

        return;
      }

      reading = true;

      if (cursor === 0) setLoading(true);

      try {
        do {
          readAgain = false;
          let watermark: number;

          do {
            const page = await desktop.thread(missionId, threadId, cursor);

            if (!active) return;
            for (const event of page.events)
              if (event.sequence > cursor) pending.set(event.sequence, event);

            watermark = page.watermark;
            const previous = cursor;
            flush();

            if (cursor < watermark && cursor === previous)
              throw new Error(
                "Thread history is incomplete. Retry to recover it from the local service.",
              );
          } while (cursor < watermark);
        } while (readAgain && active);

        if (active) {
          setLoading(false);
          setError(undefined);
        }
      } catch (failure) {
        if (active) {
          setLoading(false);
          setError(userMessage(failure));
        }
      } finally {
        reading = false;
      }
    }

    const unsubscribe = desktop.onThreadEvent((id, event) => {
      if (!active || id !== threadId || event.sequence <= cursor) return;
      pending.set(event.sequence, event);

      if (!reading) flush();
      if (pending.size > 0) void replay();
    });

    const disconnect = desktop.onConnectionChange((state) => {
      if (state.connected) void replay();
      else if (active)
        setError(
          "Connection lost. The agent may still be running; reconnect to restore its transcript.",
        );
    });

    void replay();

    return () => {
      active = false;
      unsubscribe();
      disconnect();
    };
  }, [missionId, threadId, generation]);

  const projection = useMemo(() => projectThread(events), [events]);

  return { ...projection, events, loading, error, retry };
}

type History = {
  threadId: string;
  generation: number;
  cursor: number;
  committed: ThreadEvent[];
};

export type ThreadState = ThreadProjection & {
  events: ReadonlyArray<ThreadEvent>;
  loading: boolean;
  error: string | undefined;
  retry: () => void;
};
