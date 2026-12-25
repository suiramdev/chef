import { reuseEqual } from "@chef/client-runtime/reuse-equal";
import {
  appendThreadEvent,
  projectThread,
  type ThreadProjection,
} from "@chef/client-runtime/thread-projection";
import type { ThreadEvent } from "@chef/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";

const noEvents: ReadonlyArray<ThreadEvent> = [];
const emptyProjection = projectThread(noEvents);
const rememberedThreadLimit = 12;
const publishFallbackMs = 100;
const rememberedThreads = new Map<string, RememberedThread>();

// SAFETY: thread events are append-only while Chef runs, so a reopened thread renders the history it last showed and reads only the events after its cursor; least recently shown threads are dropped past the limit.
function rememberThread(key: string, thread: RememberedThread) {
  rememberedThreads.delete(key);
  rememberedThreads.set(key, thread);

  for (const oldest of rememberedThreads.keys()) {
    if (rememberedThreads.size <= rememberedThreadLimit) break;
    rememberedThreads.delete(oldest);
  }
}

export function useThread(missionId: string, threadId: string): ThreadState {
  const key = `${missionId}:${threadId}`;
  const [history, setHistory] = useState<{
    events: ReadonlyArray<ThreadEvent>;
    projection: ThreadProjection;
  }>(() => rememberedThreads.get(key) ?? { events: noEvents, projection: emptyProjection });

  const [loading, setLoading] = useState(() => !rememberedThreads.has(key));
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
    const remembered = kept?.threadId === threadId ? undefined : rememberedThreads.get(key);
    const state: History =
      kept?.threadId === threadId && kept.generation === generation
        ? kept
        : {
            threadId,
            generation,
            cursor: remembered?.cursor ?? 0,
            committed: remembered ? [...remembered.events] : [],
            projection: remembered?.projection ?? emptyProjection,
            unpublished: false,
          };

    if (state !== kept) {
      historySurvivingHiddenTab.current = state;
      setHistory(
        remembered
          ? { events: remembered.events, projection: remembered.projection }
          : { events: noEvents, projection: emptyProjection },
      );

      setLoading(remembered === undefined);
      setError(undefined);
    }

    const committed = state.committed;
    let cursor = state.cursor;

    function commit() {
      while (pending.has(cursor + 1)) {
        cursor++;
        const event = pending.get(cursor);

        if (event) appendThreadEvent(committed, event);
        pending.delete(cursor);
        state.unpublished = true;
      }

      state.cursor = cursor;
    }

    // SAFETY: entries equal to the previous projection keep their identity, so a new event re-renders only the transcript rows it changes.
    function publish() {
      cancelScheduledPublish();

      if (!active || !state.unpublished) return;
      state.unpublished = false;
      const events = [...committed];

      state.projection = reuseEqual(state.projection, projectThread(events));
      setHistory({ events, projection: state.projection });
      rememberThread(key, { cursor: state.cursor, events, projection: state.projection });
    }

    let frame: number | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;

    function cancelScheduledPublish() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (fallback !== undefined) clearTimeout(fallback);
      frame = fallback = undefined;
    }

    // SAFETY: streamed events render at most once per frame, so a fast stream cannot queue more transcript renders than the screen draws; the timer still publishes, and keeps the remembered thread current, while frames are paused.
    function schedulePublish() {
      if (frame !== undefined || fallback !== undefined) return;
      frame = requestAnimationFrame(publish);
      fallback = setTimeout(publish, publishFallbackMs);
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
            commit();

            if (cursor < watermark && cursor === previous)
              throw new Error(
                "Conversation history is incomplete. Retry to recover it from the local service.",
              );
          } while (cursor < watermark);
        } while (readAgain && active);

        // SAFETY: history pages render once when the replay reaches the watermark, not once per page.
        publish();

        if (active) {
          setLoading(false);
          setError(undefined);
        }
      } catch (failure) {
        publish();
        rememberedThreads.delete(key);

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

      if (!reading) {
        commit();
        schedulePublish();
      }

      if (pending.size > 0) void replay();
    });

    const disconnect = desktop.onConnectionChange((connection) => {
      if (connection.connected) void replay();
      else if (active)
        setError(
          "Connection lost. The agent may still be running; reconnect to restore its transcript.",
        );
    }, threadId);

    // SAFETY: a tab hidden in the middle of a replay keeps committed events it never rendered; they are published when it is shown again.
    publish();
    void replay();

    return () => {
      active = false;
      cancelScheduledPublish();
      unsubscribe();
      disconnect();
    };
  }, [key, missionId, threadId, generation]);

  return useMemo(
    () => ({ ...history.projection, events: history.events, loading, error, retry }),
    [history, loading, error, retry],
  );
}

type RememberedThread = {
  cursor: number;
  events: ReadonlyArray<ThreadEvent>;
  projection: ThreadProjection;
};

type History = {
  threadId: string;
  generation: number;
  cursor: number;
  committed: ThreadEvent[];
  projection: ThreadProjection;
  unpublished: boolean;
};

export type ThreadState = ThreadProjection & {
  events: ReadonlyArray<ThreadEvent>;
  loading: boolean;
  error: string | undefined;
  retry: () => void;
};
