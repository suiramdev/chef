/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";

import type { EnvironmentRoute } from "@chef/client-runtime/links";
import {
  decodeRequest,
  type DevicePlatform,
  protocolVersion,
  type Reply,
  type Request,
} from "@chef/protocol";

import { PairingError, type PairingFailure } from "../src/model/pairing-failure";
import type { PairingTarget } from "../src/model/pairing-input";
import {
  type CodeSessionOptions,
  openCodeSession,
  type PairingSession,
  PairingSessions,
} from "../src/model/pairing-session";

const url = "http://127.0.0.1:18787";
const target: PairingTarget = { url, credential: { kind: "code", code: "7KQM-4XPD" } };
const machine = { id: "machine-1", name: "mac-maison", platform: "darwin" };
const platform: DevicePlatform = { os: "ios", osVersion: "26.1", model: "iPhone" };
const token = `cdt_${"a".repeat(43)}`;

type Answer = (request: Request) => DistributiveOmit<Reply, "id"> | null;

type DistributiveOmit<Value, Key extends PropertyKey> = Value extends unknown
  ? Omit<Value, Key>
  : never;

type Behaviour = {
  readonly openAfterMs?: number;
  readonly expiresAt?: string;
  readonly answer?: Answer;
};

class FakeSocket extends EventTarget implements WebSocket {
  static opened: FakeSocket[] = [];
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  binaryType: BinaryType = "blob";
  bufferedAmount = 0;
  extensions = "";
  protocol = "";
  readyState: number = this.CONNECTING;
  onopen: WebSocket["onopen"] = null;
  onclose: WebSocket["onclose"] = null;
  onerror: WebSocket["onerror"] = null;
  onmessage: WebSocket["onmessage"] = null;
  readonly sent: Request[] = [];

  constructor(
    readonly url: string,
    private readonly answer: Answer,
    openAfterMs: number,
  ) {
    super();
    FakeSocket.opened.push(this);
    setTimeout(() => {
      this.readyState = this.OPEN;
      this.onopen?.(new Event("open"));
    }, openAfterMs);
  }

  send(data: string) {
    const request = decodeRequest(JSON.parse(data));
    const reply = this.answer(request);

    this.sent.push(request);

    if (reply)
      setTimeout(() => {
        const event = new MessageEvent("message", {
          data: JSON.stringify({ id: request.id, ...reply }),
        });

        this.onmessage?.(event);
      }, 0);
  }

  close() {
    this.readyState = this.CLOSED;
  }

  ping() {}

  pong() {}

  terminate() {
    this.close();
  }

  drop() {
    this.readyState = this.CLOSED;
    this.onclose?.(new CloseEvent("close", { code: 4401 }));
  }
}

function daemon(behaviour: Behaviour = {}): Required<Behaviour> {
  const expiresAt = behaviour.expiresAt ?? new Date(Date.now() + 300_000).toISOString();

  return {
    openAfterMs: behaviour.openAfterMs ?? 0,
    expiresAt,
    answer:
      behaviour.answer ??
      (({ command }) => {
        switch (command.type) {
          case "hello":
            return {
              type: "hello",
              protocolVersion,
              daemonVersion: "test",
              environmentId: "env-1",
              machine,
              capabilities: { pairing: true },
              managed: false,
              scopes: [],
            };
          case "pairing-preview":
            return {
              type: "pairing-preview",
              preview: {
                environmentId: "env-1",
                machine,
                url,
                network: "localhost",
                scopes: ["read", "operate", "terminal"],
                deviceName: null,
                expiresAt,
              },
            };
          case "pair-device":
            return {
              type: "device-paired",
              token,
              environmentId: "env-1",
              machine,
              device: {
                id: "6f1c2a52-7d3e-4c1b-9a8e-2b5d4c3a1f00",
                name: command.deviceName,
                scopes: ["read", "operate", "terminal"],
                clientKind: "mobile",
                platform: command.platform ?? null,
                createdAt: new Date().toISOString(),
                lastSeenAt: null,
                lastSeenIp: null,
                online: false,
              },
            };
          default:
            return null;
        }
      }),
  };
}

const realFetch = globalThis.fetch;

let ticketAnswer: {
  status: number;
  body: { ticket: string; expiresInMs: number } | { error: string };
};

let stored: Array<{ route: EnvironmentRoute; label: string }>;

beforeEach(() => {
  FakeSocket.opened = [];
  stored = [];
  ticketAnswer = { status: 200, body: { ticket: "ticket-1", expiresInMs: 30_000 } };
  globalThis.fetch = Object.assign(
    async () => new Response(JSON.stringify(ticketAnswer.body), { status: ticketAnswer.status }),
    { preconnect: realFetch.preconnect },
  );
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

function options(behaviour: Required<Behaviour>, reachMs = 1_000): CodeSessionOptions {
  return {
    pairing: {
      client: { kind: "mobile", version: "test" },
      createWebSocket: (address) =>
        new FakeSocket(address, behaviour.answer, behaviour.openAfterMs),
    },
    reachMs,
    platform: () => platform,
    store: async (route, label) => {
      stored.push({ route, label });

      return "key-1";
    },
  };
}

async function failureOf(work: Promise<object>): Promise<PairingFailure | string> {
  try {
    await work;

    return "resolved";
  } catch (cause) {
    return cause instanceof PairingError ? cause.failure : String(cause);
  }
}

test("one connection previews, then pairs with the device name and platform", async () => {
  const session = await openCodeSession(target, "7KQM-4XPD", options(daemon()));

  expect(session.preview).toMatchObject({
    target,
    machine,
    network: "localhost",
    scopes: ["read", "operate", "terminal"],
    registersDevice: true,
  });

  const paired = await session.pair("iPhone cuisine");
  const [socket] = FakeSocket.opened;

  expect(FakeSocket.opened).toHaveLength(1);
  expect(socket?.sent.map((request) => request.command.type)).toEqual([
    "hello",
    "pairing-preview",
    "pair-device",
  ]);

  expect(socket?.sent[2]?.command).toMatchObject({ deviceName: "iPhone cuisine", platform });
  expect(socket?.readyState).toBe(WebSocket.CLOSED);
  expect(stored).toEqual([{ route: { url, token }, label: "mac-maison" }]);
  expect(paired).toMatchObject({ key: "key-1", url, usedCode: true, machine });
});

test("closing after the preview sends nothing more and closes the socket", async () => {
  const session = await openCodeSession(target, "7KQM-4XPD", options(daemon()));

  session.close();

  const [socket] = FakeSocket.opened;

  expect(socket?.readyState).toBe(WebSocket.CLOSED);
  expect(socket?.sent.map((request) => request.command.type)).toEqual(["hello", "pairing-preview"]);
  expect(stored).toEqual([]);
});

test("a computer that doesn't answer in time gives up, and the late connection is closed", async () => {
  const opening = openCodeSession(target, "7KQM-4XPD", options(daemon({ openAfterMs: 60 }), 20));

  expect(await failureOf(opening)).toEqual({ kind: "unreachable", target, timedOut: true });

  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(FakeSocket.opened).toHaveLength(1);
  expect(FakeSocket.opened[0]?.readyState).toBe(WebSocket.CLOSED);
});

test("a refused ticket for a used code shows the single code screen", async () => {
  ticketAnswer = { status: 401, body: { error: "pairing-used" } };

  expect(await failureOf(openCodeSession(target, "7KQM-4XPD", options(daemon())))).toEqual({
    kind: "code-unusable",
    machineName: null,
  });

  expect(FakeSocket.opened).toHaveLength(0);
});

test("a connection dropped after the code expired reads as an unusable code naming the computer", async () => {
  const session = await openCodeSession(
    target,
    "7KQM-4XPD",
    options(daemon({ expiresAt: new Date(Date.now() - 1_000).toISOString() })),
  );

  FakeSocket.opened[0]?.drop();

  expect(await failureOf(session.pair("iPhone"))).toEqual({
    kind: "code-unusable",
    machineName: "mac-maison",
  });

  expect(stored).toEqual([]);
});

function fakeSession(): PairingSession & { closed: number } {
  const session = {
    closed: 0,
    preview: {
      target,
      machine,
      url,
      network: "localhost" as const,
      scopes: ["read" as const],
      deviceName: null,
      expiresAt: null,
      registersDevice: true,
    },
    close: () => {
      session.closed += 1;
    },
    pair: async () => ({
      key: "key-1",
      machine,
      url,
      network: "localhost" as const,
      scopes: ["read" as const],
      usedCode: true,
    }),
  };

  return session;
}

test("a newer scan supersedes a session still opening, which is closed once it opens", async () => {
  const sessions = new PairingSessions();
  const first = fakeSession();
  const second = fakeSession();
  const opening = Promise.withResolvers<PairingSession>();

  const superseded = sessions.open(() => opening.promise);
  const current = await sessions.open(async () => second);

  opening.resolve(first);

  expect(await superseded).toBeNull();
  expect(first.closed).toBe(1);
  expect(current).toBe(second);
  expect(second.closed).toBe(0);
});

test("leaving the screen closes the live session and drops late failures", async () => {
  const sessions = new PairingSessions();
  const live = fakeSession();

  await sessions.open(async () => live);
  sessions.discard();

  expect(live.closed).toBe(1);

  const failing = Promise.withResolvers<PairingSession>();
  const late = sessions.open(() => failing.promise);

  sessions.discard();
  failing.reject(new PairingError({ kind: "failed", detail: "too late" }));

  expect(await late).toBeNull();
});

test("leaving mid-exchange keeps the connection so the token is still stored", async () => {
  const sessions = new PairingSessions();
  const live = fakeSession();
  const exchange = Promise.withResolvers<void>();
  let storedToken = false;
  const session = await sessions.open(async () => ({
    ...live,
    pair: async (name) => {
      await exchange.promise;
      storedToken = true;

      return live.pair(name);
    },
  }));

  if (!session) throw new Error("The session should be live");

  const pairing = sessions.pair(session, "iPhone");

  sessions.discard();
  exchange.resolve();

  expect(await pairing).toBeNull();
  expect(live.closed).toBe(0);
  expect(storedToken).toBe(true);
});
