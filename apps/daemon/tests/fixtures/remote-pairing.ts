import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { protocolVersion, type Response } from "@chef/protocol";
import { Effect, Schedule, Schema } from "effect";
import WebSocket from "ws";

import { type DaemonClient, open, withDaemon } from "./daemon-client";

const staticToken = randomBytes(32).toString("base64url");

const environment: NodeJS.ProcessEnv = {
  ...process.env,
  CHEF_DAEMON_TOKEN: staticToken,
  CHEF_DAEMON_TOKEN_SCOPES: "read",
};

delete environment.CHEF_DAEMON_TCP;

delete environment.CHEF_DAEMON_MANAGED;

const hello = {
  type: "hello",
  protocolVersion,
  client: { kind: "mobile", version: "test" },
} as const;

const eventually = (description: string, check: () => boolean) =>
  Effect.suspend(() =>
    check() ? Effect.void : Effect.fail(new Error(`Still waiting: ${description}`)),
  ).pipe(Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }));

function isReply<Type extends Response["type"]>(
  response: Response,
  type: Type,
): response is Extract<Response, { type: Type }> {
  return response.type === type;
}

function reply<Type extends Response["type"]>(
  response: Response,
  type: Type,
): Extract<Response, { type: Type }> {
  if (!isReply(response, type)) assert.fail(`Expected ${type}, got ${JSON.stringify(response)}`);

  return response;
}

function errorCode(response: Response): string | undefined {
  return response.type === "error" ? (response.code ?? response.message) : undefined;
}

const connect = (port: number, bearer: string) =>
  Effect.tryPromise({
    try: () =>
      open(
        () =>
          new WebSocket(`ws://127.0.0.1:${port}/`, {
            headers: { Authorization: `Bearer ${bearer}` },
          }),
      ),
    catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
  });

const decodeTicketBody = Schema.decodeUnknownSync(
  Schema.Struct({ ticket: Schema.optional(Schema.String), error: Schema.optional(Schema.String) }),
);

const ticket = (port: number, bearer: string) =>
  Effect.promise(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/v1/ws-ticket`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearer}` },
    });

    return { status: response.status, body: decodeTicketBody(await response.json()) };
  });

const withTicket = (port: number, bearer: string) =>
  Effect.gen(function* () {
    const issued = yield* ticket(port, bearer);
    assert.equal(issued.status, 200, JSON.stringify(issued.body));

    return yield* Effect.promise(() =>
      open(() => new WebSocket(`ws://127.0.0.1:${port}/?ticket=${String(issued.body.ticket)}`)),
    );
  });

const pushesOf = <Type extends Response["type"]>(client: DaemonClient, type: Type) =>
  client.pushes.filter((push): push is Extract<Response, { type: Type }> => push.type === type);

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-pairing-"))),
    (dataDir) =>
      Effect.gen(function* () {
        const paired = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const initial = reply(
              yield* admin.request({ type: "remote-listener" }),
              "remote-listener",
            );

            assert.equal(initial.listener.state, "off");
            assert.equal(initial.listener.staticToken, true);
            assert.ok(initial.listener.candidates.some((item) => item.host === "127.0.0.1"));
            assert.ok(
              initial.listener.candidates.every(
                (item) =>
                  item.kind === "loopback" ||
                  item.host.startsWith("100.") ||
                  item.network === "netbird",
              ),
              "only loopback and overlay addresses are offered",
            );

            assert.equal(
              errorCode(yield* admin.request({ type: "start-pairing", scopes: ["read"] })),
              "listener-disabled",
            );

            assert.equal(
              errorCode(
                yield* admin.request({ type: "enable-remote-listener", host: "0.0.0.0", port: 0 }),
              ),
              "address-not-allowed",
            );

            assert.equal(
              errorCode(
                yield* admin.request({
                  type: "enable-remote-listener",
                  host: "127.0.0.1",
                  port: 0,
                  publicUrl: "http://plain.example",
                }),
              ),
              "invalid-url",
            );

            const enabled = reply(
              yield* admin.request({ type: "enable-remote-listener", host: "127.0.0.1", port: 0 }),
              "remote-listener",
            ).listener;

            const port = enabled.port ?? 0;
            assert.ok(enabled.state === "listening" && port > 0, JSON.stringify(enabled));
            assert.equal(enabled.url, `http://127.0.0.1:${port}`);
            assert.equal(enabled.source, "settings");
            yield* eventually("the listener change push", () =>
              pushesOf(admin, "remote-listener-changed").some(
                (push) => push.listener.state === "listening",
              ),
            );

            const fallback = yield* connect(port, staticToken);
            const fallbackHello = reply(yield* fallback.request(hello), "hello");
            assert.deepEqual(fallbackHello.scopes, ["read"]);
            assert.equal(fallbackHello.capabilities.pairing, true);
            assert.equal(fallbackHello.capabilities["listener-control"], true);
            assert.equal(fallbackHello.capabilities["tcp-listener"], true);
            assert.equal(
              errorCode(
                yield* fallback.request({ type: "start-pairing", scopes: ["read", "admin"] }),
              ),
              "forbidden",
              "the read-only static token can't delegate anything",
            );

            assert.equal(
              errorCode(
                yield* admin.request({ type: "start-pairing", url: "http://192.168.1.4:8787" }),
              ),
              "unsafe-address",
              "a plain-LAN address would send the token in clear",
            );

            assert.equal(
              errorCode(yield* admin.request({ type: "start-pairing", ttlSeconds: 10 })),
              "invalid-ttl",
            );

            const started = reply(
              yield* admin.request({
                type: "start-pairing",
                scopes: ["read", "read"],
                deviceName: null,
              }),
              "pairing-started",
            );

            assert.match(started.secret, /^cps_[A-Za-z0-9_-]{43}$/);
            assert.equal(
              started.link,
              `chef://pair?env=${encodeURIComponent(`http://127.0.0.1:${port}`)}#${started.secret}`,
            );

            assert.deepEqual(started.offer.scopes, ["read"]);
            assert.equal(started.offer.network, "localhost");
            assert.match(started.shortCode, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
            assert.ok(!JSON.stringify(started.offer).includes(started.secret));
            assert.ok(!JSON.stringify(started.offer).includes(started.shortCode));

            const access = reply(yield* admin.request({ type: "remote-access" }), "remote-access");
            assert.deepEqual(
              access.offers.map((offer) => offer.id),
              [started.offer.id],
            );

            assert.ok(!JSON.stringify(access).includes(started.secret), "offers hide the secret");
            assert.ok(!JSON.stringify(access).includes(started.shortCode), "and the short code");

            const pairing = yield* withTicket(port, started.secret);
            const pairingHello = reply(yield* pairing.request(hello), "hello");
            assert.deepEqual(pairingHello.scopes, []);

            const preview = reply(
              yield* pairing.request({ type: "pairing-preview" }),
              "pairing-preview",
            ).preview;

            assert.deepEqual(
              {
                environmentId: preview.environmentId,
                url: preview.url,
                network: preview.network,
                scopes: preview.scopes,
                expiresAt: preview.expiresAt,
              },
              {
                environmentId: fallbackHello.environmentId,
                url: `http://127.0.0.1:${port}`,
                network: "localhost",
                scopes: ["read"],
                expiresAt: started.offer.expiresAt,
              },
            );

            assert.equal(preview.machine.name, fallbackHello.machine.name);

            const typed = started.shortCode.toLowerCase().replace("-", "");
            const byCode = yield* withTicket(port, typed);
            reply(yield* byCode.request(hello), "hello");
            assert.deepEqual(
              reply(yield* byCode.request({ type: "pairing-preview" }), "pairing-preview").preview,
              preview,
              "previewing never consumes the offer, whichever code opened it",
            );

            assert.equal(
              errorCode(yield* pairing.request({ type: "snapshot" })),
              "forbidden",
              "a pairing connection runs nothing but pair-device",
            );

            assert.equal(
              errorCode(
                yield* pairing.request({
                  type: "pair-device",
                  deviceName: "Phone",
                  scopes: ["read", "operate"],
                }),
              ),
              "scope-not-delegable",
            );

            const device = reply(
              yield* pairing.request({
                type: "pair-device",
                deviceName: "Phone",
                platform: { os: "android", osVersion: "16", model: "Pixel 10" },
              }),
              "device-paired",
            );

            assert.match(device.token, /^cdt_[A-Za-z0-9_-]{43}$/);
            assert.deepEqual(device.device.scopes, ["read"]);
            assert.equal(device.device.name, "Phone");
            assert.equal(device.device.clientKind, "mobile");
            assert.deepEqual(device.device.platform, {
              os: "android",
              osVersion: "16",
              model: "Pixel 10",
            });

            assert.equal(device.environmentId, fallbackHello.environmentId);
            yield* Effect.promise(() => pairing.closed);
            assert.equal(
              yield* Effect.promise(() => byCode.closed),
              4401,
              "other connections waiting on the consumed offer are closed",
            );

            yield* eventually("the consumed pairing push", () =>
              pushesOf(admin, "pairing-changed").some(
                (push) =>
                  push.change.status === "consumed" && push.change.device.id === device.device.id,
              ),
            );

            const reused = yield* ticket(port, started.secret);
            assert.deepEqual(reused, { status: 401, body: { error: "pairing-used" } });
            assert.equal(
              (yield* ticket(port, "cps_not-a-real-secret")).body.error,
              "pairing-unknown",
            );

            assert.equal((yield* ticket(port, started.shortCode)).body.error, "pairing-used");

            const phone = yield* connect(port, device.token);
            const phoneHello = reply(yield* phone.request(hello), "hello");
            assert.deepEqual(phoneHello.scopes, ["read"]);
            reply(yield* phone.request({ type: "snapshot" }), "snapshot");

            const denied = [
              yield* phone.request({
                type: "set-mission-read",
                missionId: randomUUID(),
                read: true,
              }),
              yield* phone.request({ type: "start-pairing", scopes: ["read"] }),
              yield* phone.request({ type: "list-devices" }),
              yield* phone.request({ type: "disable-remote-listener" }),
              yield* phone.request({ type: "pair-device", deviceName: "Again" }),
            ];

            assert.deepEqual(denied.map(errorCode), [
              "forbidden",
              "forbidden",
              "forbidden",
              "forbidden",
              "forbidden",
            ]);

            const listed = reply(yield* admin.request({ type: "list-devices" }), "devices");
            const serialized = JSON.stringify(listed);
            const tokenHash = createHash("sha256").update(device.token).digest("hex");
            assert.ok(!serialized.includes(device.token), "list-devices never returns tokens");
            assert.ok(!serialized.includes(tokenHash), "list-devices never returns token hashes");
            assert.ok(!/hash/i.test(serialized));
            assert.deepEqual(
              listed.devices.map((item) => [item.id, item.online, item.lastSeenIp]),
              [[device.device.id, true, "127.0.0.1"]],
            );

            yield* eventually("the device online push", () =>
              pushesOf(admin, "devices-changed").some((push) =>
                push.devices.some((item) => item.online && item.lastSeenAt !== null),
              ),
            );

            const renamed = reply(
              yield* admin.request({
                type: "rename-device",
                deviceId: device.device.id,
                name: "Work phone",
              }),
              "devices",
            );

            assert.equal(renamed.devices[0]?.name, "Work phone");

            const offlinePushes = pushesOf(admin, "devices-changed").length;
            phone.close();
            yield* eventually("the device offline push", () =>
              pushesOf(admin, "devices-changed")
                .slice(offlinePushes)
                .some((push) => push.devices.every((item) => !item.online)),
            );

            const cancelled = reply(
              yield* admin.request({ type: "start-pairing", scopes: ["read", "operate"] }),
              "pairing-started",
            );

            const waiting = yield* withTicket(port, cancelled.secret);
            reply(
              yield* admin.request({ type: "cancel-pairing", pairingId: cancelled.offer.id }),
              "pairing-offers",
            );

            assert.equal(yield* Effect.promise(() => waiting.closed), 4401);
            assert.equal((yield* ticket(port, cancelled.secret)).body.error, "pairing-cancelled");

            fallback.close();
            admin.close();

            return { port, token: device.token, deviceId: device.device.id };
          }),
        );

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const listener = reply(
              yield* admin.request({ type: "remote-listener" }),
              "remote-listener",
            ).listener;

            assert.equal(listener.state, "listening", "the listener setting survives a restart");
            assert.equal(listener.port, paired.port);
            assert.equal(listener.source, "settings");

            const reconnect = () =>
              Effect.retry(connect(paired.port, paired.token), {
                schedule: Schedule.spaced("100 millis"),
                times: 50,
              });

            const phone = yield* reconnect();
            assert.deepEqual(reply(yield* phone.request(hello), "hello").scopes, ["read"]);

            reply(yield* admin.request({ type: "disable-remote-listener" }), "remote-listener");
            yield* Effect.promise(() => phone.closed);
            const kept = reply(yield* admin.request({ type: "list-devices" }), "devices");
            assert.deepEqual(
              kept.devices.map((item) => [item.id, item.online]),
              [[paired.deviceId, false]],
              "stopping the listener revokes nothing",
            );

            assert.match(
              (yield* Effect.flip(connect(paired.port, paired.token))).message,
              /ECONNREFUSED/,
            );

            reply(
              yield* admin.request({
                type: "enable-remote-listener",
                host: "127.0.0.1",
                port: paired.port,
              }),
              "remote-listener",
            );

            const back = yield* reconnect();
            assert.deepEqual(reply(yield* back.request(hello), "hello").scopes, ["read"]);

            const revoked = reply(
              yield* admin.request({ type: "revoke-device", deviceId: paired.deviceId }),
              "devices",
            );

            assert.deepEqual(revoked.devices, []);
            assert.equal(yield* Effect.promise(() => back.closed), 4401, "revoking disconnects");

            const refused = yield* Effect.flip(connect(paired.port, paired.token));
            assert.match(refused.message, /401/);
            assert.deepEqual(yield* ticket(paired.port, paired.token), {
              status: 401,
              body: { error: "revoked" },
            });

            assert.deepEqual(yield* ticket(paired.port, `cdt_${"x".repeat(43)}`), {
              status: 401,
              body: { error: "token-refused" },
            });

            const fallback = yield* connect(paired.port, staticToken);
            reply(yield* fallback.request(hello), "hello");

            const occupied = createServer();
            const taken = yield* Effect.promise(
              () =>
                new Promise<number>((done) =>
                  occupied.listen(0, "127.0.0.1", () => {
                    const address = occupied.address();
                    done(address !== null && address instanceof Object ? address.port : 0);
                  }),
                ),
            );

            const inUse = yield* admin.request({
              type: "enable-remote-listener",
              host: "127.0.0.1",
              port: taken,
            });

            assert.equal(errorCode(inUse), "port-in-use");
            assert.ok(inUse.type === "error" && inUse.details?.kind === "port-in-use");
            assert.equal(inUse.details.port, taken);
            assert.ok(
              inUse.details.pid === null || inUse.details.pid === process.pid,
              JSON.stringify(inUse.details),
            );

            // SAFETY: enable binds before unbind (#166), so a taken port keeps the current listener.
            occupied.close();

            reply(yield* fallback.request({ type: "snapshot" }), "snapshot");

            const stillUp = reply(
              yield* admin.request({ type: "remote-listener" }),
              "remote-listener",
            ).listener;

            assert.equal(stillUp.state, "listening", "a taken port keeps the current listener up");
            assert.equal(stillUp.port, paired.port);
            fallback.close();

            const reenabled = reply(
              yield* admin.request({
                type: "enable-remote-listener",
                host: "127.0.0.1",
                port: paired.port,
                publicUrl: "https://chef.tail1234.ts.net/",
              }),
              "remote-listener",
            ).listener;

            assert.equal(reenabled.url, "https://chef.tail1234.ts.net");
            const advertised = reply(
              yield* admin.request({ type: "start-pairing", scopes: ["operate"] }),
              "pairing-started",
            );

            assert.ok(advertised.link.startsWith("chef://pair?env=https%3A%2F%2Fchef.tail1234"));
            assert.equal(advertised.offer.network, "overlay-tailscale");

            const again = yield* connect(paired.port, staticToken);
            reply(yield* again.request(hello), "hello");
            again.close();
            yield* admin.request({ type: "disable-remote-listener" });
            admin.close();
          }),
        );

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const admin = yield* daemon.unix();
            const listener = reply(
              yield* admin.request({ type: "remote-listener" }),
              "remote-listener",
            ).listener;

            assert.equal(listener.state, "off", "a disabled listener stays off after restart");
            assert.equal(listener.saved?.port, paired.port);

            reply(
              yield* admin.request({ type: "enable-remote-listener", host: "127.0.0.1", port: 0 }),
              "remote-listener",
            );

            const port =
              reply(yield* admin.request({ type: "remote-listener" }), "remote-listener").listener
                .port ?? 0;

            const statuses: number[] = [];

            for (let attempt = 0; attempt < 21; attempt += 1)
              statuses.push((yield* ticket(port, `wrong-${attempt}-${"x".repeat(40)}`)).status);

            assert.deepEqual(statuses.slice(0, 20), Array<number>(20).fill(401));
            assert.equal(statuses[20], 429, "an address that keeps failing is rate limited");
            assert.equal((yield* ticket(port, staticToken)).status, 429);
            admin.close();
          }),
        );

        const envPort = 20_000 + Math.floor(Math.random() * 20_000);

        yield* withDaemon(
          dataDir,
          { ...environment, CHEF_DAEMON_TCP: `127.0.0.1:${envPort}` },
          (daemon) =>
            Effect.gen(function* () {
              const admin = yield* daemon.unix();
              const listener = reply(
                yield* admin.request({ type: "remote-listener" }),
                "remote-listener",
              ).listener;

              assert.equal(listener.source, "env");
              assert.equal(listener.port, envPort);
              assert.deepEqual(
                [
                  errorCode(
                    yield* admin.request({
                      type: "enable-remote-listener",
                      host: "127.0.0.1",
                      port: 0,
                    }),
                  ),
                  errorCode(yield* admin.request({ type: "disable-remote-listener" })),
                ],
                ["env-override", "env-override"],
              );

              reply(yield* (yield* connect(envPort, staticToken)).request(hello), "hello");
              admin.close();
            }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("Pairing, device scopes, revocation and the runtime listener behaved.");
