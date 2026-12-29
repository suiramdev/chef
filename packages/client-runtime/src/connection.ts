import type { ThreadEvent, Mission } from "@chef/domain";
import {
  type ClientKind,
  type Command,
  compatibleProtocol,
  decodeResponse,
  type ErrorCode,
  isPush,
  protocolVersion,
  type Push,
  type Reply,
} from "@chef/protocol";
import { Option, Result, Schema } from "effect";

import { type EnvironmentRoute, webSocketUrl } from "./links";

export type TransportState =
  | "idle"
  | "connecting"
  | "connected"
  | "offline"
  | "incompatible"
  | "unauthorized"
  | "revoked";

export type HelloReply = Extract<Reply, { type: "hello" }>;

export type ConnectionOptions = {
  readonly route: EnvironmentRoute;
  readonly accepts?: ReadonlyArray<Push["type"]>;
  readonly client: { readonly kind: ClientKind; readonly version: string };
  readonly onState?: (state: TransportState, detail: string | null) => void;
  readonly onPush?: (push: Push) => void;
  readonly createWebSocket?: (url: string) => WebSocket;
  readonly maxBackoffMs?: number;
};

export class RequestFailed extends Error {
  override readonly name = "RequestFailed";

  constructor(
    message: string,
    readonly field?: string,
    readonly code?: ErrorCode,
  ) {
    super(message);
  }
}

type Pending = {
  readonly resolve: (reply: Reply) => void;
  readonly reject: (error: RequestFailed) => void;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly errorReplies: boolean;
};

const stableAfterMs = 10_000;

type TicketOutcome =
  | { readonly kind: "ticket"; readonly ticket: string }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "revoked" }
  | { readonly kind: "failed"; readonly detail: string };

const decodeTicket = Schema.decodeUnknownOption(Schema.Struct({ ticket: Schema.String }));
const decodeRefusal = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }));

export const revokedCloseCode = 4401;

function isReplyOf<Type extends Reply["type"]>(
  reply: Reply,
  type: Type,
): reply is Extract<Reply, { type: Type }> {
  return reply.type === type;
}

export class EnvironmentConnection {
  state: TransportState = "idle";
  hello: HelloReply | null = null;

  private socket: WebSocket | null = null;
  private readonly pending = new Map<string, Pending>();
  private attempt = 0;
  private sequence = 0;
  private stopped = true;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stableTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: ConnectionOptions) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
    this.failPending("Disconnected");
    this.setState("idle", null);
  }

  retryNow(): void {
    if (this.stopped || this.state === "connecting" || this.state === "connected") return;
    this.clearTimers();
    this.attempt = 0;
    void this.connect();
  }

  async call<Type extends Reply["type"]>(
    command: Command,
    expected: Type,
    timeoutMs = 15_000,
  ): Promise<Extract<Reply, { type: Type }>> {
    if (this.state !== "connected") throw new RequestFailed("Not connected to this environment.");
    const reply = await this.send(command, timeoutMs);

    if (!isReplyOf(reply, expected)) throw new RequestFailed(`Unexpected ${reply.type} reply.`);

    return reply;
  }

  request(command: Command, timeoutMs = 15_000): Promise<Reply> {
    if (this.state !== "connected")
      return Promise.reject(new RequestFailed("Not connected to this environment."));

    return this.send(command, timeoutMs, true);
  }

  private send(command: Command, timeoutMs: number, errorReplies = false): Promise<Reply> {
    const socket = this.socket;

    if (!socket || socket.readyState !== 1)
      return Promise.reject(new RequestFailed("Not connected to this environment."));

    this.sequence += 1;
    const id = `${Date.now().toString(36)}-${this.sequence}`;
    const { promise, resolve, reject } = Promise.withResolvers<Reply>();
    const timer = setTimeout(() => {
      this.pending.delete(id);
      reject(new RequestFailed(`${command.type} timed out.`));
    }, timeoutMs);

    this.pending.set(id, { resolve, reject, timer, errorReplies });
    socket.send(JSON.stringify({ id, command }));

    return promise;
  }

  private async connect(): Promise<void> {
    this.setState("connecting", null);
    const { url, token } = this.options.route;
    const outcome = await fetch(`${url}/v1/ws-ticket`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response): Promise<TicketOutcome> => {
        if (response.status === 401 || response.status === 403) {
          const refusal = Option.getOrUndefined(
            decodeRefusal(await response.json().catch(() => null)),
          );

          return refusal?.error === "revoked" ? { kind: "revoked" } : { kind: "unauthorized" };
        }

        return Option.match(decodeTicket(response.ok ? await response.json() : null), {
          onNone: () => ({ kind: "failed", detail: `Ticket request failed (${response.status})` }),
          onSome: ({ ticket }) => ({ kind: "ticket", ticket }),
        });
      })
      .catch((cause: Error): TicketOutcome => ({ kind: "failed", detail: cause.message }));

    if (outcome.kind === "unauthorized") {
      this.setState("unauthorized", "The daemon refused this token.");

      return;
    }

    if (outcome.kind === "revoked") {
      this.setState("revoked", "This device was removed from the environment. Pair it again.");

      return;
    }

    if (outcome.kind === "failed") {
      this.scheduleRetry(outcome.detail);

      return;
    }

    if (this.stopped) return;

    const create = this.options.createWebSocket ?? ((address: string) => new WebSocket(address));
    const socket = create(webSocketUrl(url, outcome.ticket));
    this.socket = socket;
    socket.onopen = () => void this.handshake(socket);
    socket.onmessage = (event) => this.receive(String(event.data));
    socket.onclose = (event) => this.closed(socket, event.code, event.reason);
  }

  private async handshake(socket: WebSocket): Promise<void> {
    const reply = await this.send(
      {
        type: "hello",
        protocolVersion,
        client: this.options.client,
        accepts: this.options.accepts,
      },
      10_000,
    ).catch((cause: Error) => cause);

    if (reply instanceof Error || reply.type !== "hello") {
      socket.close();

      return;
    }

    if (!compatibleProtocol(reply.protocolVersion)) {
      this.hello = reply;
      this.stopped = true;
      this.setState(
        "incompatible",
        `This environment speaks protocol ${reply.protocolVersion}; this app speaks ${protocolVersion}.`,
      );

      socket.close();

      return;
    }

    if (this.socket !== socket) return;

    this.hello = reply;
    this.setState("connected", null);
    this.stableTimer = setTimeout(() => {
      this.attempt = 0;
    }, stableAfterMs);
  }

  private receive(data: string): void {
    const decoded = Result.try(() => decodeResponse(JSON.parse(data)));

    if (Result.isFailure(decoded)) return;
    const response = decoded.success;

    if (isPush(response)) {
      this.options.onPush?.(response);

      return;
    }

    const pending = this.pending.get(response.id);

    if (!pending) return;
    this.pending.delete(response.id);
    clearTimeout(pending.timer);

    if (response.type === "error" && !pending.errorReplies)
      pending.reject(new RequestFailed(response.message, response.field, response.code));
    else pending.resolve(response);
  }

  private closed(socket: WebSocket, code: number, reason: string): void {
    if (this.socket !== socket) return;
    this.socket = null;

    if (this.stableTimer) clearTimeout(this.stableTimer);
    this.failPending("Connection lost");

    if (code === revokedCloseCode && reason === "revoked") {
      this.setState("revoked", "This device was removed from the environment. Pair it again.");

      return;
    }

    if (
      this.stopped ||
      this.state === "incompatible" ||
      this.state === "unauthorized" ||
      this.state === "revoked"
    )
      return;

    this.scheduleRetry("Connection lost");
  }

  private scheduleRetry(detail: string): void {
    if (this.stopped) return;
    this.setState("offline", detail);
    const cap = this.options.maxBackoffMs ?? 300_000;
    const delay = Math.min(cap, 500 * 2 ** this.attempt) * (0.5 + Math.random() * 0.5);
    this.attempt += 1;
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }

  private failPending(message: string): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new RequestFailed(message));
    }

    this.pending.clear();
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.stableTimer) clearTimeout(this.stableTimer);
    this.retryTimer = null;
    this.stableTimer = null;
  }

  private setState(state: TransportState, detail: string | null): void {
    this.state = state;
    this.options.onState?.(state, detail);
  }
}

export async function loadThread(
  connection: EnvironmentConnection,
  missionId: string,
  after = 0,
): Promise<{ mission: Mission; events: ReadonlyArray<ThreadEvent>; cursor: number }> {
  const events: Array<ThreadEvent> = [];
  let cursor = after;

  for (;;) {
    const page = await connection.call(
      { type: "thread", missionId, after: cursor },
      "thread-state",
    );

    events.push(...page.events);
    cursor = page.cursor;

    if (page.events.length === 0 || page.cursor >= page.watermark)
      return { mission: page.mission, events, cursor };
  }
}
