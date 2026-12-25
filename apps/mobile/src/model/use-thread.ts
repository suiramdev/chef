import { reuseEqual } from "@chef/client-runtime/reuse-equal";
import {
  appendThreadEvent,
  projectThread,
  type ThreadProjection,
} from "@chef/client-runtime/thread-projection";
import type { ThreadEvent } from "@chef/domain";
import { useCallback, useEffect, useState } from "react";

import { environments } from "./environments";
import { messageOf } from "./remote";

const rememberedLimit = 8;
const publishEveryMs = 60;
const empty = projectThread([]);

type Log = {
  cursor: number;
  readonly events: Array<ThreadEvent>;
  projection: ThreadProjection;
};

const remembered = new Map<string, Log>();

function logOf(id: string): Log {
  const known = remembered.get(id);

  if (known) {
    remembered.delete(id);
    remembered.set(id, known);

    return known;
  }

  const log: Log = { cursor: 0, events: [], projection: empty };
  remembered.set(id, log);

  for (const oldest of remembered.keys()) {
    if (remembered.size <= rememberedLimit) break;
    remembered.delete(oldest);
  }

  return log;
}

export type ThreadState = ThreadProjection & {
  readonly events: ReadonlyArray<ThreadEvent>;
  readonly loading: boolean;
  readonly error: string | null;
  readonly retry: () => void;
};

export function useThread(
  key: string | null,
  missionId: string,
  threadId = missionId,
): ThreadState {
  const id = `${key} ${threadId}`;
  const [state, setState] = useState(() => {
    const log = logOf(id);

    return { id, projection: log.projection, events: [...log.events], loading: log.cursor === 0 };
  });

  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    if (!key) return;
    const log = logOf(id);
    const early = new Map<number, ThreadEvent>();
    let active = true;
    let reading = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const publish = () => {
      timer = null;

      if (!active) return;
      log.projection = reuseEqual(log.projection, projectThread(log.events));
      setState({ id, projection: log.projection, events: [...log.events], loading: false });
    };

    const commit = () => {
      for (let next = early.get(log.cursor + 1); next; next = early.get(log.cursor + 1)) {
        log.cursor = next.sequence;
        early.delete(next.sequence);
        appendThreadEvent(log.events, next);
      }
    };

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
          let watermark = 0;

          do {
            const from = log.cursor;
            const page = await environments.call(
              key,
              { type: "thread", missionId, threadId, after: from },
              "thread-state",
              30_000,
            );

            if (!active) return;

            for (const event of page.events)
              if (event.sequence > log.cursor) early.set(event.sequence, event);

            watermark = page.watermark;
            commit();

            if (log.cursor < watermark && log.cursor === from)
              throw new Error("The conversation came back incomplete.");
          } while (log.cursor < watermark);
        } while (again);

        publish();
        setError(null);
      } catch (cause) {
        if (active) setError(messageOf(cause));
      } finally {
        reading = false;
      }
    };

    setState({
      id,
      projection: log.projection,
      events: [...log.events],
      loading: log.cursor === 0,
    });

    setError(null);
    void read();

    const stopPushes = environments.onPush(key, (push) => {
      if (push.type !== "thread-event" || push.threadId !== threadId) return;
      if (push.event.sequence <= log.cursor) return;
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

      if (timer) clearTimeout(timer);
      stopPushes();
      stopConnected();
    };
  }, [attempt, id, key, missionId, threadId]);

  const shown = state.id === id ? state : { projection: empty, events: [], loading: true };

  return { ...shown.projection, events: shown.events, loading: shown.loading, error, retry };
}
