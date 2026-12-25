/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { EnvironmentConnection, type TransportState } from "../src/connection";
import { parsePairLink, type PairingSecretLink } from "../src/links";
import {
  openPairing,
  PairingFailed,
  pairingTarget,
  pairWithSecret,
  previewPairing,
} from "../src/pairing";

const daemonEntry = resolve(import.meta.dir, "../../../apps/daemon/dist/index.js");
const adminToken = randomBytes(32).toString("base64url");
const port = 20_000 + Math.floor(Math.random() * 20_000);
const url = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "chef-pairing-"));
const client = { kind: "mobile", version: "test" } as const;
let daemon: ChildProcess | undefined;
let admin: EnvironmentConnection;

function waitFor(state: TransportState, connection: EnvironmentConnection): Promise<void> {
  const { promise, resolve: done, reject } = Promise.withResolvers<void>();
  const started = Date.now();
  const poll = () => {
    if (connection.state === state) done();
    else if (Date.now() - started > 10_000) reject(new Error(`Still ${connection.state}`));
    else setTimeout(poll, 50);
  };

  poll();

  return promise;
}

async function offer(scopes: ReadonlyArray<"read" | "operate" | "terminal">) {
  const started = await admin.call({ type: "start-pairing", scopes }, "pairing-started");
  const link = parsePairLink(started.link);

  if (link?.kind !== "secret") throw new Error(`Not a secret link: ${started.link}`);

  return {
    started,
    link: { url: link.url, secret: link.secret } satisfies PairingSecretLink,
  };
}

async function failure(operation: Promise<unknown>): Promise<string> {
  const error = await operation.then(
    () => null,
    (cause: unknown) => cause,
  );

  return error instanceof PairingFailed ? error.code : String(error);
}

beforeAll(async () => {
  if (!existsSync(daemonEntry))
    throw new Error("The daemon isn't built: run `bun run test` here, which builds it first");

  daemon = spawn(process.env.CHEF_NODE_EXECUTABLE ?? "node", [daemonEntry], {
    env: {
      ...process.env,
      CHEF_CONNECTOR_CATALOG_URL: "http://127.0.0.1:9/catalog.json",
      CHEF_MARKETPLACE_URL: "http://127.0.0.1:9/marketplace.json",
      CHEF_DATA_DIR: dataDir,
      CHEF_PROJECTS_DIR: join(dataDir, "projects"),
      CHEF_DAEMON_TCP: `127.0.0.1:${port}`,
      CHEF_DAEMON_TOKEN: adminToken,
      CHEF_DAEMON_TOKEN_SCOPES: "admin",
    },
    stdio: "ignore",
  });

  admin = new EnvironmentConnection({
    route: { url, token: adminToken },
    client,
    maxBackoffMs: 200,
  });

  admin.start();
  await waitFor("connected", admin);
});

afterAll(() => {
  admin?.stop();
  daemon?.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
});

test("a scanned link is previewed, then becomes a device token with the offered scopes", async () => {
  const { started, link } = await offer(["read", "operate"]);
  const urls: string[] = [];
  const options = {
    client,
    createWebSocket: (address: string) => {
      urls.push(address);

      return new WebSocket(address);
    },
  };

  const preview = await previewPairing(link, options);

  expect(preview).toMatchObject({
    environmentId: admin.hello?.environmentId ?? "",
    url,
    network: "localhost",
    scopes: ["read", "operate"],
    expiresAt: started.offer.expiresAt,
  });

  const session = await openPairing(link, options);

  expect(session.preview).toEqual(preview);

  const paired = await session.pair({
    deviceName: "Phone",
    platform: { os: "ios", osVersion: "26.1", model: "iPhone" },
  });

  expect(urls).toHaveLength(2);

  for (const address of urls) {
    expect(address).not.toContain(link.secret);
    expect(address).not.toContain(paired.route.token);
  }

  expect(paired.route.url).toBe(url);
  expect(paired.route.token).toStartWith("cdt_");
  expect(paired.device).toMatchObject({
    name: "Phone",
    scopes: ["read", "operate"],
    platform: { os: "ios", osVersion: "26.1", model: "iPhone" },
  });

  expect(paired.environmentId).toBe(admin.hello?.environmentId ?? "");

  const device = new EnvironmentConnection({ route: paired.route, client });
  device.start();
  await waitFor("connected", device);

  expect(device.hello?.scopes).toEqual(["read", "operate"]);

  const listed = await admin.call({ type: "list-devices" }, "devices");

  expect(listed.devices.find((item) => item.id === paired.device.id)).toMatchObject({
    online: true,
    lastSeenIp: "127.0.0.1",
  });

  await admin.call({ type: "revoke-device", deviceId: paired.device.id }, "devices");
  await waitFor("revoked", device);
  device.stop();

  const again = new EnvironmentConnection({ route: paired.route, client });
  again.start();
  await waitFor("revoked", again);
  again.stop();

  expect(await failure(pairWithSecret(link, { deviceName: "Thief", client }))).toBe("pairing-used");
});

test("an unknown token is refused, distinct from a revoked one", async () => {
  const stranger = new EnvironmentConnection({
    route: { url, token: `cdt_${"x".repeat(43)}` },
    client,
  });

  stranger.start();
  await waitFor("unauthorized", stranger);
  stranger.stop();
});

test("the typed short code pairs like the secret", async () => {
  const { started } = await offer(["read"]);
  const target = pairingTarget(url, started.shortCode.toLowerCase().replace("-", " "));

  expect(target).toEqual({ url, secret: started.shortCode });

  const paired = await pairWithSecret(target ?? { url, secret: "" }, {
    deviceName: "Tablet",
    client,
  });

  expect(paired.device.scopes).toEqual(["read"]);
  expect(pairingTarget(url, "ABC-12")).toBeNull();
  expect(await failure(openPairing({ url, secret: "nope" }, { client }))).toBe("invalid-code");
});

test("a device can narrow its scopes but not widen them", async () => {
  const { link } = await offer(["read", "operate"]);
  const session = await openPairing(link, { client });

  expect(await failure(session.pair({ deviceName: "Phone", scopes: ["terminal"] }))).toBe(
    "scope-not-delegable",
  );

  const narrowed = await pairWithSecret(link, { deviceName: "Phone", client, scopes: ["read"] });

  expect(narrowed.device.scopes).toEqual(["read"]);
});

test("cancelled and unknown secrets fail with their own codes", async () => {
  const { started, link } = await offer(["read"]);
  await admin.call({ type: "cancel-pairing", pairingId: started.offer.id }, "pairing-offers");

  expect(await failure(pairWithSecret(link, { deviceName: "Phone", client }))).toBe(
    "pairing-cancelled",
  );

  expect(
    await failure(
      pairWithSecret({ url, secret: `cps_${"x".repeat(43)}` }, { deviceName: "Phone", client }),
    ),
  ).toBe("pairing-unknown");
});

test("plain http outside loopback and overlays is refused before any request", async () => {
  expect(
    await failure(
      pairWithSecret(
        { url: "http://chef.example.com", secret: "cps_x" },
        { deviceName: "Phone", client },
      ),
    ),
  ).toBe("insecure-route");
});
