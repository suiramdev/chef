import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import type { Database } from "@chef/database";
import { memberTokenPrefix } from "@chef/protocol/team";
import { log } from "evlog";

import { connectionAccess } from "../remote/access";
import type { RemoteAuthConfig } from "../remote/auth-config";
import { DeviceRegistry } from "../remote/devices";
import { RemoteGate } from "../remote/gate";
import { TcpListener, type ListenerOptions } from "../remote/listener";
import { TeamLinks } from "../remote/team-links";
import type { Connections } from "./connections";
import { reportError } from "./report-error";

const refusedUpgrade = {
  401: "Unauthorized",
  403: "Forbidden",
  429: "Too Many Requests",
} as const;

export function openRemoteEndpoint(
  store: Database,
  remoteAuth: RemoteAuthConfig,
  { sockets, access, tcpClients, broadcast }: Connections,
) {
  const publishDevices = () =>
    registry.devices().then(
      (devices) => broadcast({ type: "devices-changed", devices }),
      (cause: unknown) => reportError("devices_failed", cause),
    );

  const registry = new DeviceRegistry(store, {
    pairingChanged: (change) => broadcast({ type: "pairing-changed", change }),
    devicesChanged: () => void publishDevices(),
    pairingClosed: (pairingId) => closePairing(pairingId),
    deviceRevoked: (deviceId) => {
      gate.forget((identity) => identity.kind === "device" && identity.deviceId === deviceId);

      for (const client of tcpClients((connection) => connection.deviceId === deviceId))
        client.close(4401, "revoked");
    },
    connectedDevices: () =>
      new Set(
        tcpClients(() => true).flatMap((client) => {
          const deviceId = access.get(client)?.deviceId;

          return deviceId && client.readyState === client.OPEN ? [deviceId] : [];
        }),
      ),
  });

  const closePairing = (pairingId: string) => {
    gate.forget((identity) => identity.kind === "pairing" && identity.pairingId === pairingId);

    for (const client of tcpClients((connection) => connection.pairingId === pairingId))
      client.close(4401, "Pairing closed");
  };

  const teamLinks = new TeamLinks(store, () => {
    gate.forget((identity) => identity.kind === "member");

    for (const client of tcpClients((connection) => connection.member !== null))
      client.close(4401, "Team unlinked");
  });

  const gate = new RemoteGate(remoteAuth, {
    authenticate: (bearer) =>
      bearer.startsWith(memberTokenPrefix)
        ? teamLinks.authenticate(bearer)
        : registry.authenticate(bearer),
    stillValid: (identity) =>
      identity.kind === "member" ? teamLinks.stillValid(identity) : registry.stillValid(identity),
  });

  const upgradeTcp = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    // SAFETY: Node hands an upgrade socket over without an error listener; a client resetting it (e.g. after a refusal) would otherwise crash the daemon.
    socket.on("error", () => socket.destroy());
    const outcome = await gate.authorizeUpgrade(request).catch((cause: unknown) => {
      reportError("daemon_tcp_failed", cause);

      return { kind: "refused", status: 401, code: "token-refused" } as const;
    });

    if (outcome.kind === "refused") {
      const body = JSON.stringify({ error: outcome.code });
      log.warn({ action: "Chef daemon TCP connection refused", status: outcome.status });
      socket.end(
        `HTTP/1.1 ${outcome.status} ${refusedUpgrade[outcome.status]}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
      );

      return;
    }

    if (!listener.listening || socket.destroyed) {
      socket.destroy();

      return;
    }

    sockets.handleUpgrade(request, socket, head, (client) => {
      const connection = connectionAccess(
        outcome.identity,
        request.socket.remoteAddress?.replace(/^::ffff:/, "") ?? null,
      );

      access.set(client, connection);
      sockets.emit("connection", client, request);
      const { deviceId, member } = connection;

      if (member) {
        const expiry = setTimeout(
          () => client.close(4401, "token-expired"),
          Math.max(0, member.expiresAt - Date.now()),
        );

        client.once("close", () => clearTimeout(expiry));
      }

      if (deviceId) {
        client.once("close", () => void publishDevices());
        void registry
          .markSeen(deviceId, connection.ip)
          .catch((cause: unknown) => reportError("device_seen_failed", cause))
          .then(publishDevices);
      }
    });
  };

  let listenerOptions: ListenerOptions = { staticToken: remoteAuth.staticToken !== null };

  if (process.env.CHEF_DAEMON_LOOPBACK_ONLY === "1")
    listenerOptions = {
      ...listenerOptions,
      interfaces: () => ({
        lo: [{ address: "127.0.0.1", family: "IPv4" as const }],
      }),
    };

  const listener = new TcpListener(
    store,
    {
      request: (request, response) =>
        void gate.handleHttp(request, response).catch((cause: unknown) => {
          reportError("daemon_tcp_failed", cause);

          if (!response.headersSent) response.writeHead(500).end();
        }),
      upgrade: (request, socket, head) => void upgradeTcp(request, socket, head),
      closeConnections: () => {
        for (const client of tcpClients(() => true)) client.terminate();
        gate.forget(() => true);
      },
      changed: () => listenerChanged(),
      reportError: (cause) => reportError("daemon_tcp_failed", cause),
    },
    listenerOptions,
  );

  const overlayDomains = (process.env.CHEF_DAEMON_OVERLAY_DOMAINS ?? "")
    .split(",")
    .map((domain) => domain.trim())
    .filter((domain) => domain !== "");

  const listenerChanged = () =>
    broadcast({ type: "remote-listener-changed", listener: listener.status() });

  return { registry, teamLinks, listener, overlayDomains, closePairing, listenerChanged };
}

export type RemoteEndpoint = ReturnType<typeof openRemoteEndpoint>;
