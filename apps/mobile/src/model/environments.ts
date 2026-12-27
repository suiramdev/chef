import {
  EnvironmentConnection,
  type HelloReply,
  RequestFailed,
  type TransportState,
} from "@chef/client-runtime/connection";
import type { EnvironmentRoute } from "@chef/client-runtime/links";
import type { Command, Push, Reply, Snapshot } from "@chef/protocol";
import { Match, Option, Schema } from "effect";
import Constants from "expo-constants";

import { deleteSecret, readSecret, writeSecret } from "../lib/secure-storage";
import { pluginPagesPrototype } from "../prototype/bridge";

const registryKey = "chef.environments.v1";
export const clientVersion = Constants.expoConfig?.version ?? "0.0.0";

const SavedEnvironment = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  url: Schema.String,
  environmentId: Schema.NullOr(Schema.String),
  name: Schema.optional(Schema.NullOr(Schema.String)),
  enabled: Schema.optional(Schema.Boolean),
});

type SavedEnvironment = typeof SavedEnvironment.Type;

const decodeSaved = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(SavedEnvironment)),
);

export type EnvironmentView = Omit<SavedEnvironment, "name" | "enabled"> & {
  readonly name: string | null;
  readonly enabled: boolean;
  readonly platform: string | null;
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

type PushListener = (push: Push) => void;

const replySnapshot = (reply: Reply): Snapshot | null =>
  Match.value(reply).pipe(
    Match.discriminators("type")({
      snapshot: ({ snapshot }) => snapshot,
      "project-created": ({ snapshot }) => snapshot,
      "draft-created": ({ snapshot }) => snapshot,
      "mission-started": ({ snapshot }) => snapshot,
    }),
    Match.orElse(() => null),
  );

function tokenKey(key: string): string {
  return `chef.environment.${key}.token`;
}

function randomKey(): string {
  return `env${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

class EnvironmentStore {
  private readonly live = new Map<string, Live>();
  private readonly listeners = new Set<() => void>();
  private readonly pushListeners = new Map<string, Set<PushListener>>();
  private readonly connectedListeners = new Set<(key: string) => void>();
  private view: ReadonlyArray<EnvironmentView> = [];
  private loading: Promise<void> | null = null;
  ready = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ReadonlyArray<EnvironmentView> => this.view;

  load(): Promise<void> {
    this.loading ??= this.read();

    return this.loading;
  }

  private async read(): Promise<void> {
    const saved = Option.getOrElse(decodeSaved(await readSecret(registryKey)), () => []);

    for (const environment of saved) {
      const token = await readSecret(tokenKey(environment.key));

      if (token) this.open(environment, { url: environment.url, token });
    }

    this.ready = true;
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

  async rename(key: string, name: string | null): Promise<void> {
    const entry = this.live.get(key);

    if (!entry) return;
    entry.saved = { ...entry.saved, name };
    this.publish();
    await this.persist();
  }

  async setEnabled(key: string, enabled: boolean): Promise<void> {
    const entry = this.live.get(key);

    if (!entry) return;
    entry.saved = { ...entry.saved, enabled };

    if (enabled) entry.connection.start();
    else entry.connection.stop();

    this.publish();
    await this.persist();
  }

  async call<Type extends Reply["type"]>(
    key: string,
    command: Command,
    expected: Type,
    timeoutMs?: number,
  ): Promise<Extract<Reply, { type: Type }>> {
    const entry = this.live.get(key);

    if (!entry) throw new RequestFailed("This server isn’t paired with this phone.");
    const reply = await entry.connection.call(command, expected, timeoutMs);
    this.receiveSnapshot(entry, replySnapshot(reply));

    return reply;
  }

  private receiveSnapshot(entry: Live, snapshot: Snapshot | null): void {
    if (!snapshot || (entry.snapshot && snapshot.revision < entry.snapshot.revision)) return;
    entry.snapshot = snapshot;
    this.publish();
  }

  retry(key: string): void {
    this.live.get(key)?.connection.retryNow();
  }

  async refreshAll(): Promise<void> {
    await Promise.all(
      [...this.live.values()]
        .filter((entry) => entry.connection.state === "connected")
        .map((entry) =>
          entry.connection.call({ type: "snapshot" }, "snapshot").then(
            ({ snapshot }) => this.receiveSnapshot(entry, snapshot),
            () => undefined,
          ),
        ),
    );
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

  onPush(key: string, listener: PushListener): () => void {
    const listeners = this.pushListeners.get(key) ?? new Set();
    listeners.add(listener);
    this.pushListeners.set(key, listeners);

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
      accepts: pluginPagesPrototype ? ["plugin-event"] : undefined,
      onState: (state, detail) => void this.changed(saved.key, state, detail),
      onPush: (push) => {
        const entry = this.live.get(saved.key);

        if (!entry) return;

        if (push.type === "snapshot-changed") this.receiveSnapshot(entry, push.snapshot);

        for (const listener of this.pushListeners.get(saved.key) ?? []) listener(push);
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

    if (saved.enabled !== false) connection.start();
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

    await entry.connection.call({ type: "snapshot" }, "snapshot").then(
      ({ snapshot }) => {
        entry.snapshot = snapshot;
      },
      (cause: unknown) => {
        entry.detail = cause instanceof Error ? cause.message : "Snapshot failed";
      },
    );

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
      name: entry.saved.name ?? null,
      enabled: entry.saved.enabled !== false,
      platform: entry.connection.hello?.machine.platform ?? null,
      label:
        entry.saved.name ??
        entry.snapshot?.machine.name ??
        entry.connection.hello?.machine.name ??
        entry.saved.label,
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
