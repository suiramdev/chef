import type { Command, Reply } from "@chef/protocol";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { toastError } from "../ui/toast";
import { environments } from "./environments";
import { useEnvironment } from "./use-environments";

export const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : "Something went wrong.";

type Entry<Value> = {
  readonly value: Value | undefined;
  readonly error: string | null;
  readonly loading: boolean;
};

export type Remote<Value> = Entry<Value> & {
  readonly refresh: () => Promise<void>;
  readonly reload: () => Promise<void>;
};

const idle: Entry<never> = { value: undefined, error: null, loading: false };
const kept = new Map<string, Entry<unknown>>();
const reading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function keep(id: string, entry: Entry<unknown>) {
  kept.set(id, entry);

  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => listeners.delete(listener);
};

export function forget(prefix: string): void {
  for (const id of kept.keys()) if (id.startsWith(prefix)) kept.delete(id);
}

export function useRemote<Type extends Reply["type"]>(
  key: string | null | undefined,
  command: Command | null,
  expected: Type,
  options: { readonly timeoutMs?: number; readonly refreshOn?: unknown } = {},
): Remote<Extract<Reply, { type: Type }>> {
  const environment = useEnvironment(key);
  const connected = environment?.state === "connected";
  const id = environment && command ? `${environment.key} ${JSON.stringify(command)}` : null;
  const { timeoutMs, refreshOn } = options;
  const latest = useRef(command);
  latest.current = command;

  const entry = useSyncExternalStore(
    subscribe,
    () => (id === null ? idle : (kept.get(id) ?? idle)),
    () => idle,
  );

  const environmentKey = environment?.key;

  const refresh = useCallback((): Promise<void> => {
    const asked = latest.current;

    if (id === null || !environmentKey || !asked) return Promise.resolve();
    const running = reading.get(id);

    if (running) return running;
    keep(id, { ...(kept.get(id) ?? idle), loading: true });

    const read = environments
      .call(environmentKey, asked, expected, timeoutMs)
      .then(
        (value) => keep(id, { value, error: null, loading: false }),
        (cause: unknown) =>
          keep(id, { value: kept.get(id)?.value, error: messageOf(cause), loading: false }),
      )
      .finally(() => reading.delete(id));

    reading.set(id, read);

    return read;
  }, [environmentKey, expected, id, timeoutMs]);

  const reload = useCallback(
    (): Promise<void> => (id === null ? undefined : reading.get(id))?.then(refresh) ?? refresh(),
    [id, refresh],
  );

  useEffect(() => {
    if (connected) void refresh();
  }, [connected, refresh, refreshOn]);

  // SAFETY: an entry is only ever written under an id holding its command, by the call that expected this reply type.
  return { ...(entry as Entry<Extract<Reply, { type: Type }>>), refresh, reload };
}

export type Send = {
  readonly busy: boolean;
  readonly pending: string | null;
  readonly send: <Type extends Reply["type"]>(
    command: Command,
    expected: Type,
    options?: { readonly tag?: string; readonly timeoutMs?: number; readonly quiet?: boolean },
  ) => Promise<Extract<Reply, { type: Type }> | null>;
};

export function useSend(key: string | null | undefined): Send {
  const [pending, setPending] = useState<string | null>(null);
  const environment = useEnvironment(key);
  const environmentKey = environment?.key;

  const send = useCallback<Send["send"]>(
    async (command, expected, options = {}) => {
      if (!environmentKey) {
        toastError("This server isn’t paired with this phone.");

        return null;
      }

      setPending(options.tag ?? command.type);

      try {
        return await environments.call(environmentKey, command, expected, options.timeoutMs);
      } catch (cause) {
        if (!options.quiet) toastError(messageOf(cause));

        return null;
      } finally {
        setPending(null);
      }
    },
    [environmentKey],
  );

  return { busy: pending !== null, pending, send };
}
