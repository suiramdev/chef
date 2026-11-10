import type { Response } from "@chef/protocol";
import { Effect, Match } from "effect";
import { log } from "evlog";

import type { ConnectionAccess } from "../../remote/access";
import { RemoteAccessError } from "../../remote/devices";
import { assertSafeAdvertisedUrl, normalizeHttpUrl, pairingNetwork } from "../../remote/network";
import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";
import type { Services } from "../services";

const types = [
  "remote-access",
  "remote-listener",
  "enable-remote-listener",
  "disable-remote-listener",
  "start-pairing",
  "pairing-preview",
  "cancel-pairing",
  "list-devices",
  "rename-device",
  "revoke-device",
] as const;

export const isRemoteAccessCommand = commandsOf(types);

const handleRemoteAccess = (
  { store, remote }: Services,
  id: string,
  command: CommandOf<(typeof types)[number]>,
  connection: ConnectionAccess,
): Promise<Response> => {
  const { registry, listener, overlayDomains, listenerChanged } = remote;

  return Match.value(command).pipe(
    Match.withReturnType<Promise<Response>>(),
    Match.when({ type: "remote-access" }, async () => ({
      id,
      type: "remote-access",
      listener: listener.status(),
      offers: registry.pendingOffers(),
      devices: await registry.devices(),
    })),
    Match.when({ type: "remote-listener" }, async () => ({
      id,
      type: "remote-listener",
      listener: listener.status(),
    })),
    Match.when({ type: "enable-remote-listener" }, async ({ host, port, publicUrl }) => {
      await listener.enable(host, port, publicUrl ?? null);
      registry.cancelAll();
      const status = listener.status();
      log.info({ action: "Chef daemon TCP listener enabled", host, port: status.port });
      listenerChanged();

      return { id, type: "remote-listener", listener: status };
    }),
    Match.when({ type: "disable-remote-listener" }, async () => {
      await listener.disable();
      registry.cancelAll();
      log.info({ action: "Chef daemon TCP listener disabled" });
      listenerChanged();

      return { id, type: "remote-listener", listener: listener.status() };
    }),
    Match.when({ type: "start-pairing" }, async ({ scopes, deviceName, ttlSeconds, url }) => {
      const advertised = listener.url();

      if (!advertised)
        throw new RemoteAccessError(
          "Turn on remote access before pairing a device.",
          "listener-disabled",
        );

      const pairingUrl = url ? normalizeHttpUrl(url, ["http:", "https:"]) : advertised;
      assertSafeAdvertisedUrl(pairingUrl, overlayDomains);

      const started = registry.startPairing(
        {
          scopes,
          deviceName: deviceName ?? null,
          ttlSeconds,
          url: pairingUrl,
          network: pairingNetwork(pairingUrl),
        },
        connection,
      );

      log.info({
        action: "Chef pairing started",
        pairingId: started.offer.id,
        scopes: started.offer.scopes.join(","),
      });

      return { id, type: "pairing-started", ...started };
    }),
    Match.when({ type: "pairing-preview" }, async () => {
      const offer = registry.pendingOffer(connection.pairingId ?? "");
      const machine = await store.machine();

      return {
        id,
        type: "pairing-preview",
        preview: {
          environmentId: machine.id,
          machine,
          url: offer.url,
          network: offer.network,
          scopes: offer.scopes,
          deviceName: offer.deviceName,
          expiresAt: offer.expiresAt,
        },
      };
    }),
    Match.when({ type: "cancel-pairing" }, async ({ pairingId }) => {
      registry.cancelPairing(pairingId);

      return { id, type: "pairing-offers", offers: registry.pendingOffers() };
    }),
    Match.when({ type: "list-devices" }, async () => ({
      id,
      type: "devices",
      devices: await registry.devices(),
    })),
    Match.when({ type: "rename-device" }, async ({ deviceId, name }) => {
      await registry.rename(deviceId, name);

      return { id, type: "devices", devices: await registry.devices() };
    }),
    Match.when({ type: "revoke-device" }, async ({ deviceId }) => {
      await registry.revoke(deviceId);
      log.info({ action: "Chef device revoked", deviceId });

      return { id, type: "devices", devices: await registry.devices() };
    }),
    Match.exhaustive,
  );
};

export const pairDevice: Handler<CommandOf<"pair-device">> = (
  { store, remote },
  { id, connection, send },
  command,
) =>
  Effect.gen(function* () {
    const { registry, closePairing } = remote;
    const pairingId = connection.pairingId ?? "";
    const paired = yield* attempt(() =>
      registry.pair(pairingId, {
        deviceName: command.deviceName,
        scopes: command.scopes,
        clientKind: connection.client?.kind ?? null,
        platform: command.platform,
        ip: connection.ip,
      }),
    );

    const machine = yield* attempt(() => store.machine());
    log.info({
      action: "Chef device paired",
      deviceId: paired.device.id,
      scopes: paired.device.scopes.join(","),
    });

    send({ id, type: "device-paired", ...paired, environmentId: machine.id, machine });
    closePairing(pairingId);

    return sent;
  });

export const remoteAccessCommand: Handler<CommandOf<(typeof types)[number]>> = (
  services,
  { id, connection, send },
  command,
) =>
  Effect.gen(function* () {
    send(yield* attempt(() => handleRemoteAccess(services, id, command, connection)));

    return sent;
  });
