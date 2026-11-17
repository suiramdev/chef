/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createConnection, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import type { WebSocket } from "ws";

import { openConnections } from "../src/server/connections";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

// SAFETY: a raw socket that stops reading after the handshake is a window whose main process is busy; everything the daemon sends then waits in its own buffer.
async function stalledClient() {
  const directory = await mkdtemp(path.join(tmpdir(), "chef-connections-"));
  const address = path.join(directory, "daemon.sock");
  const server = createServer();
  const connections = openConnections(server);
  // SAFETY: the server emits "connection" with the accepted client as its only argument.
  const accepted = once(connections.sockets, "connection") as Promise<[WebSocket]>;

  server.listen(address);
  await once(server, "listening");

  const reader: Socket = createConnection(address);
  cleanups.push(async () => {
    reader.destroy();

    for (const client of connections.sockets.clients) client.terminate();
    server.close();
    await rm(directory, { recursive: true, force: true });
  });

  reader.write(
    [
      "GET / HTTP/1.1",
      "Host: localhost",
      "Upgrade: websocket",
      "Connection: Upgrade",
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
      "Sec-WebSocket-Version: 13",
      "",
      "",
    ].join("\r\n"),
  );

  const [client] = await accepted;

  await once(reader, "data");
  reader.pause();

  return { connections, client };
}

const devicesChanged = { type: "devices-changed", devices: [] } as const;

const imagePreview = (id: string) => ({
  id,
  type: "attachment-content" as const,
  attachment: {
    id: "00000000-0000-4000-8000-000000000003",
    name: "screenshot.png",
    mediaType: "image/png",
    size: 7 * 1024 * 1024,
  },
  data: "x".repeat(9 * 1024 * 1024),
});

const terminalOutput = (sequence: number) =>
  ({
    type: "terminal-event",
    event: {
      type: "data",
      sessionId: "00000000-0000-4000-8000-000000000001",
      executionId: "00000000-0000-4000-8000-000000000002",
      sequence,
      data: "y".repeat(16384),
    },
  }) as const;

const pushLimit = 8 * 1024 * 1024;
const pushesPastLimit = Math.ceil(pushLimit / 16384) + 64;

test("the local desktop stays connected while it reads slower than replies and pushes arrive", async () => {
  const { connections, client } = await stalledClient();

  connections.sender(client)(imagePreview("preview-1"));
  connections.sender(client)(imagePreview("preview-2"));

  for (let sequence = 1; sequence <= pushesPastLimit; sequence++)
    connections.broadcast(terminalOutput(sequence));

  expect(client.readyState).toBe(client.OPEN);
});

test("a remote client is dropped once its unread pushes pass the limit, not for replies it asked for", async () => {
  const { connections, client } = await stalledClient();

  connections.access.set(client, {
    transport: "tcp",
    scopes: ["admin"],
    deviceId: "device",
    ip: "192.0.2.1",
    pairingId: null,
    client: { kind: "mobile", version: "1.0.0" },
  });

  connections.sender(client)(imagePreview("preview-1"));
  connections.sender(client)(imagePreview("preview-2"));
  connections.broadcast(devicesChanged);

  expect(client.readyState).toBe(client.OPEN);

  let sequence = 0;

  while (client.readyState === client.OPEN && sequence < pushesPastLimit)
    connections.broadcast(terminalOutput(++sequence));

  expect(client.readyState).not.toBe(client.OPEN);
  expect(sequence * 16384).toBeGreaterThan(pushLimit * 0.95);
});
