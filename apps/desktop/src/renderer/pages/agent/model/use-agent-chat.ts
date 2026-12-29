import { reuseEqual } from "@chef/client-runtime/reuse-equal";
import {
  appendThreadEvent,
  projectThread,
  type ThreadProjection,
} from "@chef/client-runtime/thread-projection";
import type { ThreadEvent } from "@chef/domain";
import { Effect } from "effect";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { rememberedHistories } from "../../../shared/lib/remembered-histories";

const emptyProjection = projectThread([]);

type History = {
  threadId: string | null;
  events: ReadonlyArray<ThreadEvent>;
  projection: ThreadProjection;
  first: number;
  more: boolean;
};

const emptyHistory: History = {
  threadId: null,
  events: [],
  projection: emptyProjection,
  first: 0,
  more: false,
};

const rememberedChats = rememberedHistories<RememberedChat>((chat) => chat.history.events);

function append(events: ThreadEvent[], added: ReadonlyArray<ThreadEvent>) {
  for (const event of added) appendThreadEvent(events, event);

  return events;
}

export type AgentChatState = ThreadProjection & {
  threadId: string | null;
  events: ReadonlyArray<ThreadEvent>;
  first: number;
  more: boolean;
  loading: boolean;
  loadingOlder: boolean;
  error: string | undefined;
  retry(): void;
  loadOlder(): void;
};

type RememberedChat = { history: History; last: number };

type Page = Awaited<ReturnType<typeof desktop.agentChat>>;

export function useAgentChat(botId: string, knownThreadId: string | null): AgentChatState {
  const [history, setHistory] = useState<History>(
    () => rememberedChats.get(botId)?.history ?? emptyHistory,
  );

  const [loading, setLoading] = useState(() => !rememberedChats.has(botId));
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string>();
  const [generation, setGeneration] = useState(0);
  const older = useRef<() => void>(() => {});
  const retry = useCallback(() => setGeneration((value) => value + 1), []);
  const loadOlder = useCallback(() => older.current(), []);

  useEffect(() => {
    let active = true;
    let reading = false;
    let readAgain = false;
    let fetchingOlder = false;
    const remembered = rememberedChats.get(botId);
    let threadId: string | null = remembered?.history.threadId ?? knownThreadId;
    let events: ThreadEvent[] = [...(remembered?.history.events ?? [])];
    let first = remembered?.history.first ?? 0;
    let last = remembered?.last ?? 0;
    let more = remembered?.history.more ?? false;
    let projection = remembered?.history.projection ?? emptyProjection;
    let frame: number | undefined;
    const pending = new Map<number, ThreadEvent>();

    setHistory(remembered?.history ?? emptyHistory);
    setLoading(remembered === undefined);
    setError(undefined);
    setLoadingOlder(false);

    function publish() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;

      if (!active) return;

      projection = reuseEqual(projection, projectThread(events));
      const next = { threadId, events: [...events], projection, first, more };

      setHistory(next);
      rememberedChats.remember(botId, { history: next, last });
    }

    function schedulePublish() {
      if (frame === undefined) frame = requestAnimationFrame(publish);
    }

    function commit(): boolean {
      let added = false;

      while (pending.has(last + 1)) {
        last++;
        const event = pending.get(last);

        pending.delete(last);

        if (event) {
          appendThreadEvent(events, event);
          added = true;
        }
      }

      for (const sequence of pending.keys()) if (sequence <= last) pending.delete(sequence);

      return added;
    }

    function merge(page: Page) {
      const replaced = threadId !== page.threadId;

      threadId = page.threadId;

      if (replaced || events.length === 0 || page.cursor > last + 1) {
        events = append([], page.events);
        last = 0;
        first = page.cursor;
        more = page.more;
      } else {
        append(
          events,
          page.events.filter((event) => event.sequence > last),
        );
      }

      last = Math.max(last, page.watermark);
      commit();
    }

    function latest(): Promise<void> {
      if (!active) return Promise.resolve();

      if (reading) {
        readAgain = true;

        return Promise.resolve();
      }

      reading = true;

      const read: Effect.Effect<void, unknown> = Effect.suspend(() => {
        readAgain = false;

        return Effect.tryPromise({
          try: () => desktop.agentChat(botId),
          catch: (failure) => failure,
        }).pipe(
          Effect.flatMap((page) => {
            if (!active) return Effect.void;

            merge(page);

            return readAgain && active ? read : Effect.void;
          }),
        );
      });

      return Effect.runPromise(
        read.pipe(
          Effect.map(() => {
            publish();

            if (active) {
              setLoading(false);
              setError(undefined);
            }
          }),
          Effect.catch((failure) =>
            Effect.sync(() => {
              if (active) {
                setLoading(false);
                setError(userMessage(failure));
              }
            }),
          ),
          Effect.ensuring(
            Effect.sync(() => {
              reading = false;
            }),
          ),
        ),
      );
    }

    older.current = () => {
      if (!active || fetchingOlder || !more || threadId === null) return;
      fetchingOlder = true;
      setLoadingOlder(true);
      const before = first;
      const chat = threadId;

      void Effect.runPromise(
        Effect.tryPromise({
          try: () => desktop.agentChat(botId, before),
          catch: (failure) => failure,
        }).pipe(
          Effect.map((page) => {
            if (!active || page.threadId !== chat || first !== before) return;

            events = [
              ...append(
                [],
                page.events.filter((event) => event.sequence < before),
              ),
              ...events,
            ];

            first = page.cursor;
            more = page.more;
            publish();
          }),
          Effect.catch((failure) =>
            Effect.sync(() => {
              if (active) setError(userMessage(failure));
            }),
          ),
          Effect.ensuring(
            Effect.sync(() => {
              fetchingOlder = false;

              if (active) setLoadingOlder(false);
            }),
          ),
        ),
      );
    };

    const unsubscribe = desktop.onThreadEvent((id, event) => {
      if (!active || id !== threadId || event.sequence <= last) return;
      pending.set(event.sequence, event);

      if (!reading && commit()) schedulePublish();
      if (pending.size > 0) void latest();
    });

    const disconnect = desktop.onConnectionChange((connection) => {
      if (connection.connected) void latest();
      else if (active)
        setError("Connection lost. The agent may still be running; reconnect to restore its chat.");
    });

    void latest();

    return () => {
      active = false;
      older.current = () => {};

      if (frame !== undefined) cancelAnimationFrame(frame);
      unsubscribe();
      disconnect();
    };
  }, [botId, knownThreadId, generation]);

  return useMemo(
    () => ({
      ...history.projection,
      threadId: history.threadId,
      events: history.events,
      first: history.first,
      more: history.more,
      loading,
      loadingOlder,
      error,
      retry,
      loadOlder,
    }),
    [history, loading, loadingOlder, error, retry, loadOlder],
  );
}
