import {
  EnvironmentConnection,
  type HelloReply,
  type TransportState,
} from "@chef/client-runtime/connection";
import type { EnvironmentRoute } from "@chef/client-runtime/links";
import type { ConversationEvent } from "@chef/domain";
import type { Snapshot } from "@chef/protocol";

import { deleteSecret, readSecret, writeSecret } from "../lib/secure-storage";

const registryKey = "chef.environments.v1";
export const clientVersion = "0.0.0-poc";

type SavedEnvironment = {
  readonly key: string;
  readonly label: string;
  readonly url: string;
  readonly environmentId: string | null;
};

export type EnvironmentView = SavedEnvironment & {
  readonly state: TransportState;
  readonly stateSince: string | null;
  readonly detail: string | null;
  readonly hello: HelloReply | null;
  readonly snapshot: Snapshot | null;
  readonly stale: boolean;
};

type Live = {
  saved: SavedEnvironment;
  connection: EnvironmentConnection;
  state: TransportState;
  stateSince: string | null;
  detail: string | null;
  snapshot: Snapshot | null;
};

type ConversationListener = (event: ConversationEvent) => void;

function tokenKey(key: string): string {
  return `chef.environment.${key}.token`;
}

function randomKey(): string {
  return `env${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

class EnvironmentStore {
  private readonly live = new Map<string, Live>();
  private readonly listeners = new Set<() => void>();
  private readonly conversationListeners = new Map<string, Set<ConversationListener>>();
  private readonly connectedListeners = new Set<(key: string) => void>();
  private view: ReadonlyArray<EnvironmentView> = [];
  private loaded = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ReadonlyArray<EnvironmentView> => this.view;

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const raw = await readSecret(registryKey);
    const saved: ReadonlyArray<SavedEnvironment> = raw ? JSON.parse(raw) : [];

    for (const environment of saved) {
      const token = await readSecret(tokenKey(environment.key));

      if (token) this.open(environment, { url: environment.url, token });
    }

    this.publish();
  }

  async add(route: EnvironmentRoute, label: string): Promise<string> {
    const existing = [...this.live.values()].find((entry) => entry.saved.url === route.url);

    if (existing) await this.remove(existing.saved.key);

    const saved: SavedEnvironment = {
      key: randomKey(),
      label,
      url: route.url,
      environmentId: null,
    };

    await writeSecret(tokenKey(saved.key), route.token);
    this.open(saved, route);
    await this.persist();
    this.publish();

    return saved.key;
  }

  async remove(key: string): Promise<void> {
    const entry = this.live.get(key);
    entry?.connection.stop();
    this.live.delete(key);
    await deleteSecret(tokenKey(key));
    await this.persist();
    this.publish();
  }

  retry(key: string): void {
    this.live.get(key)?.connection.retryNow();
  }

  retryAll(): void {
    for (const entry of this.live.values()) entry.connection.retryNow();
  }

  connection(key: string): EnvironmentConnection | null {
    return this.live.get(key)?.connection ?? null;
  }

  findKey(environmentIdOrKey: string): string | null {
    for (const entry of this.live.values())
      if (
        entry.saved.key === environmentIdOrKey ||
        entry.saved.environmentId === environmentIdOrKey
      )
        return entry.saved.key;

    return null;
  }

  onConversationEvent(key: string, threadId: string, listener: ConversationListener): () => void {
    const id = `${key}:${threadId}`;
    const listeners = this.conversationListeners.get(id) ?? new Set();
    listeners.add(listener);
    this.conversationListeners.set(id, listeners);

    return () => listeners.delete(listener);
  }

  onConnected(listener: (key: string) => void): () => void {
    this.connectedListeners.add(listener);

    return () => this.connectedListeners.delete(listener);
  }

  private open(saved: SavedEnvironment, route: EnvironmentRoute): void {
    const connection = new EnvironmentConnection({
      route,
      client: { kind: "mobile", version: clientVersion },
      onState: (state, detail) => void this.changed(saved.key, state, detail),
      onPush: (push) => {
        const entry = this.live.get(saved.key);

        if (!entry) return;

        if (push.type === "snapshot-changed") {
          entry.snapshot = push.snapshot;
          this.publish();
        } else if (
          push.type === "conversation-event" &&
          push.conversationId === push.event.threadId
        ) {
          // SAFETY: mobile shows each Thread's primary chat, whose conversation id is the Thread id.
          const id = `${saved.key}:${push.event.threadId}`;

          for (const listener of this.conversationListeners.get(id) ?? []) listener(push.event);
        }
      },
    });

    this.live.set(saved.key, {
      saved,
      connection,
      state: "idle",
      stateSince: null,
      detail: null,
      snapshot: null,
    });

    connection.start();
  }

  private async changed(key: string, state: TransportState, detail: string | null): Promise<void> {
    const entry = this.live.get(key);

    if (!entry) return;
    if (entry.state !== state) entry.stateSince = new Date().toISOString();
    entry.state = state;
    entry.detail = detail;
    this.publish();

    if (state !== "connected") return;

    const environmentId = entry.connection.hello?.environmentId ?? null;

    if (environmentId && entry.saved.environmentId !== environmentId) {
      entry.saved = { ...entry.saved, environmentId };
      await this.persist();
    }

    try {
      const reply = await entry.connection.call({ type: "snapshot" }, "snapshot");
      entry.snapshot = reply.snapshot;
    } catch (cause) {
      entry.detail = cause instanceof Error ? cause.message : "Snapshot failed";
    }

    this.publish();

    for (const listener of this.connectedListeners) listener(key);
  }

  private async persist(): Promise<void> {
    const saved = [...this.live.values()].map((entry) => entry.saved);
    await writeSecret(registryKey, JSON.stringify(saved));
  }

  private publish(): void {
    this.view = [...this.live.values()].map((entry) => ({
      ...entry.saved,
      label: entry.connection.hello?.machine.name ?? entry.saved.label,
      state: entry.state,
      stateSince: entry.stateSince,
      detail: entry.detail,
      hello: entry.connection.hello,
      snapshot: entry.snapshot,
      stale: entry.state !== "connected",
    }));

    for (const listener of this.listeners) listener();
  }
}

export const environments = new EnvironmentStore();
