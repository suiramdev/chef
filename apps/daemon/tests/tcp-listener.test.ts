/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { createServer, type Server } from "node:net";

import type { StoredRemoteListener } from "@chef/database";

import { RemoteAccessError } from "../src/remote/devices";
import { TcpListener } from "../src/remote/listener";
import type { InterfaceTable } from "../src/remote/network";

const loopback: InterfaceTable = { lo: [{ address: "127.0.0.1", family: "IPv4" }] };
const owned: Array<{ close: () => void }> = [];

function listener(interfaces: () => InterfaceTable, saved: StoredRemoteListener | null = null) {
  let stored = saved;
  let changes = 0;
  let closes = 0;
  const tcp = new TcpListener(
    {
      remoteListener: async () => stored,
      setRemoteListener: async (next) => {
        stored = next;
      },
    },
    {
      request: (_, response) => response.end(),
      upgrade: (_, socket) => socket.destroy(),
      closeConnections: () => {
        closes += 1;
      },
      changed: () => {
        changes += 1;
      },
      reportError: () => undefined,
    },
    { staticToken: false, interfaces, pollMs: 60_000 },
  );

  owned.push({ close: () => void tcp.close() });

  return { tcp, stored: () => stored, changes: () => changes, closes: () => closes };
}

function occupy(): Promise<{ server: Server; port: number }> {
  const server = createServer();
  const { promise, resolve } = Promise.withResolvers<{ server: Server; port: number }>();
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();

    resolve({ server, port: address !== null && address instanceof Object ? address.port : 0 });
  });

  owned.push({ close: () => void server.close() });

  return promise;
}

afterEach(() => {
  for (const item of owned.splice(0)) item.close();
});

test("a taken port is reported with its holder and the listener stays off", async () => {
  const { port } = await occupy();
  const { tcp, stored } = listener(() => loopback);
  const error = await tcp.enable("127.0.0.1", port, null).then(
    () => null,
    (cause: unknown) => cause,
  );

  expect(error).toBeInstanceOf(RemoteAccessError);
  expect(error instanceof RemoteAccessError && error.code).toBe("port-in-use");
  expect(error instanceof RemoteAccessError && error.details).toMatchObject({
    kind: "port-in-use",
    host: "127.0.0.1",
    port,
  });

  const details = error instanceof RemoteAccessError ? error.details : undefined;

  expect([null, process.pid]).toContain(details?.pid ?? null);
  expect(tcp.status().state).toBe("off");
  expect(stored()).toBeNull();
});

test("a failed move to a taken port keeps the current listener up", async () => {
  const { tcp, stored } = listener(() => loopback);

  await tcp.enable("127.0.0.1", 0, null);
  const port = tcp.status().port;
  const taken = await occupy();
  const error = await tcp.enable("127.0.0.1", taken.port, null).then(
    () => null,
    (cause: unknown) => cause,
  );

  expect(error instanceof RemoteAccessError && error.code).toBe("port-in-use");
  expect(tcp.status()).toMatchObject({ state: "listening", host: "127.0.0.1", port });
  expect(stored()).toMatchObject({ enabled: true, host: "127.0.0.1", port });
  expect(await fetch(`http://127.0.0.1:${port}/`).then((response) => response.status)).toBe(200);
});

test("a failed move while unreachable keeps watching the current address", async () => {
  let interfaces = loopback;
  const { tcp } = listener(() => interfaces);

  await tcp.enable("127.0.0.1", 0, null);
  const port = tcp.status().port;

  interfaces = {};
  await tcp.check();

  expect(tcp.status().state).toBe("unreachable");

  const error = await tcp.enable("100.64.1.1", 0, null).then(
    () => null,
    (cause: unknown) => cause,
  );

  expect(error instanceof RemoteAccessError && error.code).toBe("address-not-allowed");
  expect(tcp.status()).toMatchObject({ state: "unreachable", host: "127.0.0.1", port });

  interfaces = loopback;
  await tcp.check();

  expect(tcp.status()).toMatchObject({ state: "listening", host: "127.0.0.1", port });
});

test("re-enable on the same host and port keeps the current server", async () => {
  const { tcp, stored, closes } = listener(() => loopback);

  await tcp.enable("127.0.0.1", 0, null);
  const port = tcp.status().port;

  expect(port).toBeNumber();

  await tcp.enable("127.0.0.1", port!, null);

  expect(tcp.status()).toMatchObject({ state: "listening", host: "127.0.0.1", port });
  expect(stored()).toMatchObject({ enabled: true, host: "127.0.0.1", port });
  expect(closes()).toBe(0);
  expect(await fetch(`http://127.0.0.1:${port}/`).then((response) => response.status)).toBe(200);
});

test("the listener goes unreachable when its address disappears and rebinds when it returns", async () => {
  let interfaces = loopback;
  const { tcp, stored, changes } = listener(() => interfaces);

  await tcp.enable("127.0.0.1", 0, null);
  const port = tcp.status().port;

  expect(tcp.status()).toMatchObject({ state: "listening", source: "settings" });
  expect(stored()).toMatchObject({ enabled: true, host: "127.0.0.1", port });

  interfaces = {};
  await tcp.check();

  expect(tcp.status().state).toBe("unreachable");
  expect(tcp.status().unreachableSince).toBeString();
  expect(tcp.status().url).toBeNull();
  expect(changes()).toBe(1);

  interfaces = loopback;
  await tcp.check();

  expect(tcp.status()).toMatchObject({ state: "listening", port, unreachableSince: null });
  expect(changes()).toBe(2);
  expect(await fetch(`http://127.0.0.1:${port}/`).then((response) => response.status)).toBe(200);
});

test("CHEF_DAEMON_TCP wins over Settings, which can't change it", async () => {
  const { tcp, stored } = listener(() => loopback, {
    enabled: false,
    host: "127.0.0.1",
    port: 1,
    publicUrl: null,
  });

  await tcp.boot({ host: "127.0.0.1", port: 0 });

  expect(tcp.status()).toMatchObject({ state: "listening", source: "env" });

  const refusals = await Promise.all(
    [tcp.enable("127.0.0.1", 0, null), tcp.disable()].map((operation) =>
      operation.then(
        () => null,
        (cause: unknown) => (cause instanceof RemoteAccessError ? cause.code : String(cause)),
      ),
    ),
  );

  expect(refusals).toEqual(["env-override", "env-override"]);
  expect(tcp.status().state).toBe("listening");
  expect(stored()).toMatchObject({ enabled: false, port: 1 });
});

test("a saved listener comes back at boot", async () => {
  const { port, server } = await occupy();
  await new Promise<void>((done) => server.close(() => done()));
  const { tcp } = listener(() => loopback, {
    enabled: true,
    host: "127.0.0.1",
    port,
    publicUrl: "https://chef.tail1234.ts.net",
  });

  await tcp.boot(null);

  expect(tcp.status()).toMatchObject({
    state: "listening",
    source: "settings",
    port,
    url: "https://chef.tail1234.ts.net",
  });
});

test("a private address is only listened on while it belongs to NetBird", async () => {
  const address = [{ address: "10.99.1.20", family: "IPv4" as const }];
  const saved = { enabled: true, host: "10.99.1.20", port: 8787, publicUrl: null };
  const wifi = listener(() => ({ en0: address }), saved).tcp;
  const refusal = (tcp: TcpListener) =>
    tcp.enable("10.99.1.20", 0, null).then(
      () => null,
      (cause: unknown) => (cause instanceof Error ? cause.message : String(cause)),
    );

  await wifi.boot(null);
  await wifi.check();

  expect(wifi.status().state).toBe("unreachable");
  expect(await refusal(wifi)).toStartWith("Listen on 127.0.0.1");

  const down = listener(() => loopback, saved).tcp;
  await down.boot(null);

  expect(await refusal(down)).toContain("isn't an address of this computer right now");
});
