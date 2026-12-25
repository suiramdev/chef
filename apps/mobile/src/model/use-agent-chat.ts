import { reuseEqual } from "@chef/client-runtime/reuse-equal";
import { projectThread } from "@chef/client-runtime/thread-projection";
import type { ThreadEvent } from "@chef/domain";
import { useCallback, useEffect, useRef, useState } from "react";

import { environments } from "./environments";
import { messageOf } from "./remote";
import type { ThreadState } from "./use-thread";

const publishEveryMs = 60;
const empty = projectThread([]);

export type AgentChat = ThreadState & {
  readonly threadId: string | null;
  readonly more: boolean;
  readonly loadingOlder: boolean;
  readonly loadOlder: () => void;
};

type Loaded = {
  readonly projection: typeof empty;
  readonly events: ReadonlyArray<ThreadEvent>;
  readonly threadId: string | null;
  readonly more: boolean;
  readonly loading: boolean;
};

export function useAgentChat(
  key: string | null,
  botId: string,
  knownThreadId: string | null,
): AgentChat {
  const [state, setState] = useState<Loaded>({
    projection: empty,
    events: [],
    threadId: knownThreadId,
    more: false,
    loading: true,
  });

  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const older = useRef<() => void>(() => undefined);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const loadOlder = useCallback(() => older.current(), []);

  useEffect(() => {
    if (!key) return;
    let active = true;
    let reading = false;
    let again = false;
    let fetching = false;
    let threadId = knownThreadId;
    let events: Array<ThreadEvent> = [];
    let first = 0;
    let last = 0;
    let more = false;
    let projection = empty;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const early = new Map<number, ThreadEvent>();

    const publish = () => {
      timer = null;

      if (!active) return;
      projection = reuseEqual(projection, projectThread(events));
      setState({ projection, events: [...events], threadId, more, loading: false });
    };

    const commit = () => {
      for (let next = early.get(last + 1); next; next = early.get(last + 1)) {
        last = next.sequence;
        early.delete(next.sequence);
        events.push(next);
      }

      for (const sequence of early.keys()) if (sequence <= last) early.delete(sequence);
    };

    const page = (before?: number) =>
      environments.call(key, { type: "agent-chat", botId, before }, "agent-chat-state", 30_000);

    const read = async () => {
      if (environments.connection(key)?.state !== "connected") return;

      if (reading) {
        again = true;

        return;
      }

      reading = true;

      try {
        do {
          again = false;
          const latest = await page();

          if (!active) return;
          threadId = latest.threadId;

          if (events.length === 0 || latest.cursor > last + 1) {
            events = [...latest.events];
            first = latest.cursor;
            more = latest.more;
          } else events.push(...latest.events.filter((event) => event.sequence > last));

          last = Math.max(last, latest.watermark);
          commit();
        } while (again);

        publish();
        setError(null);
      } catch (cause) {
        if (active) setError(messageOf(cause));
      } finally {
        reading = false;
      }
    };

    older.current = () => {
      if (fetching || !more) return;
      fetching = true;
      setLoadingOlder(true);

      void page(first)
        .then((earlier) => {
          if (!active) return;
          events = [...earlier.events.filter((event) => event.sequence < first), ...events];
          first = earlier.cursor;
          more = earlier.more;
          publish();
        })
        .catch((cause: unknown) => setError(messageOf(cause)))
        .finally(() => {
          fetching = false;
          setLoadingOlder(false);
        });
    };

    void read();

    const stopPushes = environments.onPush(key, (push) => {
      if (push.type !== "thread-event" || push.threadId !== threadId) return;
      if (push.event.sequence <= last) return;
      early.set(push.event.sequence, push.event);

      if (reading) return;
      commit();
      timer ??= setTimeout(publish, publishEveryMs);

      if (early.size > 0) void read();
    });

    const stopConnected = environments.onConnected((connected) => {
      if (connected === key) void read();
    });

    return () => {
      active = false;
      older.current = () => undefined;

      if (timer) clearTimeout(timer);
      stopPushes();
      stopConnected();
    };
  }, [attempt, botId, key, knownThreadId]);

  return {
    ...state.projection,
    events: state.events,
    threadId: state.threadId,
    more: state.more,
    loading: state.loading,
    loadingOlder,
    error,
    retry,
    loadOlder,
  };
}
