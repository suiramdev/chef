import type { Server } from "node:http";

import { requestPayloadLimit, Response, type Push } from "@chef/protocol";
import { Schema } from "effect";
import { WebSocketServer, type WebSocket } from "ws";

import { pushAllowed, type ConnectionAccess } from "../remote/access";

export function openConnections(server: Server) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: requestPayloadLimit });
  const access = new WeakMap<WebSocket, ConnectionAccess>();

  server.on("upgrade", (request, socket, head) => {
    sockets.handleUpgrade(request, socket, head, (client) => {
      access.set(client, {
        transport: "unix",
        scopes: ["admin"],
        deviceId: null,
        pairingId: null,
        ip: null,
        client: null,
      });

      sockets.emit("connection", client, request);
    });
  });

  const tcpClients = (matches: (connection: ConnectionAccess) => boolean) =>
    [...sockets.clients].filter((client) => {
      const connection = access.get(client);

      return connection?.transport === "tcp" && matches(connection);
    });

  const snapshotDelivery = new WeakMap<
    WebSocket,
    {
      sending: boolean;
      revision: number;
      pending: { revision: number; message: string } | undefined;
    }
  >();

  const snapshotDeliveryOf = (client: WebSocket) => {
    const known = snapshotDelivery.get(client);

    if (known) return known;
    const created = { sending: false, revision: 0, pending: undefined };

    snapshotDelivery.set(client, created);

    return created;
  };

  // SAFETY: only the newest snapshot matters, so a client that reads slowly keeps one snapshot in flight and the latest one waiting instead of a queue that outgrows the buffer limit and disconnects it. A waiting snapshot older than what the client already received is dropped.
  const sendSnapshot = (client: WebSocket, revision: number, message: string) => {
    const delivery = snapshotDeliveryOf(client);

    if (revision < delivery.revision) return;

    if (delivery.sending) {
      delivery.pending = { revision, message };

      return;
    }

    delivery.sending = true;
    delivery.revision = revision;
    client.send(message, () => {
      const pending = delivery.pending;

      delivery.sending = false;
      delivery.pending = undefined;

      if (pending && client.readyState === client.OPEN)
        sendSnapshot(client, pending.revision, pending.message);
    });
  };

  const broadcast = (push: Push) => {
    const message = JSON.stringify(Schema.encodeSync(Response)(push));

    for (const client of sockets.clients) {
      const connection = access.get(client);

      if (client.readyState !== client.OPEN) continue;
      if (!connection || !pushAllowed(connection, push)) continue;
      if (push.type === "snapshot-changed") sendSnapshot(client, push.snapshot.revision, message);
      else if (client.bufferedAmount > 8 * 1024 * 1024) client.terminate();
      else client.send(message);
    }
  };

  const sender = (socket: WebSocket) => (response: Response) => {
    if (socket.readyState !== socket.OPEN) return;

    if (
      response.type === "snapshot" ||
      response.type === "project-created" ||
      response.type === "draft-created" ||
      response.type === "mission-started"
    ) {
      const delivery = snapshotDeliveryOf(socket);

      delivery.revision = Math.max(delivery.revision, response.snapshot.revision);
    }

    socket.send(JSON.stringify(Schema.encodeSync(Response)(response)));
  };

  return { sockets, access, tcpClients, broadcast, sender };
}

export type Connections = ReturnType<typeof openConnections>;
