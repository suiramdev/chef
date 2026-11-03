import { loadThread, RequestFailed } from "@chef/client-runtime/connection";
import { buildTranscript, latestRunStatus, mergeEvents } from "@chef/client-runtime/transcript";
import type { ThreadEvent, Task } from "@chef/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { environments } from "./environments";

export function useThread(key: string | null, taskId: string) {
  const [task, setTask] = useState<Task | null>(null);
  const [events, setEvents] = useState<ReadonlyArray<ThreadEvent>>([]);
  const [error, setError] = useState<string | null>(null);
  const eventsRef = useRef<ReadonlyArray<ThreadEvent>>([]);
  const loading = useRef(false);
  const again = useRef(false);

  const apply = useCallback((next: ReadonlyArray<ThreadEvent>) => {
    eventsRef.current = next;
    setEvents(next);
  }, []);

  const sync = useCallback(async () => {
    const connection = key ? environments.connection(key) : null;

    if (!connection || connection.state !== "connected") return;
    if (loading.current) {
      again.current = true;

      return;
    }

    loading.current = true;

    try {
      const after = mergeEvents(eventsRef.current, []).contiguousThrough;
      const page = await loadThread(connection, taskId, after);
      setTask(page.task);
      const merged = mergeEvents(eventsRef.current, page.events);
      apply(merged.events);
      setError(null);
    } catch (cause) {
      setError(cause instanceof RequestFailed ? cause.message : "Couldn't load this task.");
    } finally {
      loading.current = false;
    }

    if (again.current) {
      again.current = false;
      await sync();
    }
  }, [apply, key, taskId]);

  useEffect(() => {
    if (!key) return;
    void sync();

    const stopEvents = environments.onThreadEvent(key, taskId, (event) => {
      const merged = mergeEvents(eventsRef.current, [event]);
      apply(merged.events);

      if (merged.gap) void sync();
    });

    const stopConnected = environments.onConnected((connectedKey) => {
      if (connectedKey === key) void sync();
    });

    return () => {
      stopEvents();
      stopConnected();
    };
  }, [apply, key, sync, taskId]);

  const transcript = useMemo(() => buildTranscript(events), [events]);
  const status = useMemo(() => latestRunStatus(events), [events]);

  return { task, transcript, status, error, refresh: sync };
}
