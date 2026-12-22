/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, jest, test } from "bun:test";

import type { StoredDevice } from "@chef/database";
import type { PairingChange } from "@chef/protocol";

import type { ConnectionAccess } from "../src/remote/access";
import { DeviceRegistry, type DeviceStore, RemoteAccessError } from "../src/remote/devices";

function memoryStore(): DeviceStore {
  const rows = new Map<string, { device: StoredDevice; tokenHash: string }>();
  const live = () => [...rows.values()].filter((row) => row.device.revokedAt === null);

  return {
    devices: async () => live().map((row) => row.device),
    deviceByTokenHash: async (tokenHash) =>
      [...rows.values()].find((row) => row.tokenHash === tokenHash)?.device ?? null,
    createDevice: async (device, tokenHash) => {
      rows.set(device.id, { device, tokenHash });
    },
    renameDevice: async () => false,
    revokeDevice: async (deviceId) => {
      const row = rows.get(deviceId);

      if (!row || row.device.revokedAt !== null) return false;

      row.device = { ...row.device, revokedAt: new Date().toISOString() };

      return true;
    },
    markDeviceSeen: async () => true,
  };
}

const admin: ConnectionAccess = {
  transport: "unix",
  scopes: ["admin"],
  deviceId: null,
  pairingId: null,
  member: null,
  ip: null,
  client: null,
};

function registry() {
  const changes: PairingChange[] = [];
  const closed: string[] = [];
  const devices = new DeviceRegistry(memoryStore(), {
    pairingChanged: (change) => changes.push(change),
    devicesChanged: () => undefined,
    pairingClosed: (pairingId) => closed.push(pairingId),
    deviceRevoked: () => undefined,
    connectedDevices: () => new Set(),
  });

  return { devices, changes, closed };
}

const offer = {
  scopes: undefined,
  deviceName: null,
  ttlSeconds: undefined,
  url: "http://127.0.0.1:1",
  network: "localhost",
} as const;

const phone = {
  deviceName: "Phone",
  scopes: undefined,
  clientKind: "mobile",
  platform: { os: "ios", osVersion: "26.1" },
  ip: "100.64.0.9",
} as const;

async function code(operation: Promise<unknown>): Promise<string> {
  const error = await operation.then(
    () => null,
    (cause: unknown) => cause,
  );

  return error instanceof RemoteAccessError ? error.code : String(error);
}

function thrownCode(operation: () => object): Promise<string> {
  return code(Promise.resolve().then(operation));
}

beforeEach(() => jest.useFakeTimers());

afterEach(() => jest.useRealTimers());

test("an offer expires after its time to live, even if nobody asks", async () => {
  const { devices, changes, closed } = registry();
  const started = devices.startPairing({ ...offer, ttlSeconds: 60 }, admin);

  expect(await devices.authenticate(started.secret)).toEqual({
    kind: "pairing",
    pairingId: started.offer.id,
  });

  jest.advanceTimersByTime(60_000);

  expect(changes.map((change) => change.status)).toEqual(["created", "expired"]);
  expect(closed).toEqual([started.offer.id]);
  expect(devices.pendingOffers()).toEqual([]);
  expect(await devices.authenticate(started.secret)).toEqual({
    kind: "refused",
    code: "pairing-expired",
  });

  expect(await devices.authenticate(started.shortCode)).toEqual({
    kind: "refused",
    code: "pairing-expired",
  });

  expect(await code(devices.pair(started.offer.id, phone))).toBe("pairing-expired");
});

test("time to live defaults to five minutes and stays between 30 seconds and an hour", async () => {
  const { devices } = registry();
  const started = devices.startPairing(offer, admin);

  expect(Date.parse(started.offer.expiresAt) - Date.parse(started.offer.createdAt)).toBe(300_000);
  expect(await thrownCode(() => devices.startPairing({ ...offer, ttlSeconds: 29 }, admin))).toBe(
    "invalid-ttl",
  );

  expect(await thrownCode(() => devices.startPairing({ ...offer, ttlSeconds: 3601 }, admin))).toBe(
    "invalid-ttl",
  );

  expect(devices.startPairing({ ...offer, ttlSeconds: 3600 }, admin).offer.id).toBeString();
});

test("read is always offered, and read plus operate is the default", () => {
  const { devices } = registry();

  expect(devices.startPairing(offer, admin).offer.scopes).toEqual(["read", "operate"]);
  expect(devices.startPairing({ ...offer, scopes: [] }, admin).offer.scopes).toEqual([
    "read",
    "operate",
  ]);

  expect(devices.startPairing({ ...offer, scopes: ["terminal"] }, admin).offer.scopes).toEqual([
    "read",
    "terminal",
  ]);
});

test("the short code is typable in any case, with or without its dash and with aliases", async () => {
  const { devices } = registry();
  const started = devices.startPairing(offer, admin);

  expect(started.shortCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);

  const typed = started.shortCode
    .toLowerCase()
    .replace("-", "")
    .replace(/1/g, "l")
    .replace(/0/g, "o");

  expect(await devices.authenticate(typed)).toEqual({
    kind: "pairing",
    pairingId: started.offer.id,
  });
});

test("five wrong short codes lock every pending offer", async () => {
  const { devices, changes, closed } = registry();
  const started = devices.startPairing(offer, admin);
  const wrong = started.shortCode.startsWith("0000") ? "1111-1111" : "0000-0000";

  for (let attempt = 1; attempt < 5; attempt += 1)
    expect(await devices.authenticate(wrong)).toEqual({ kind: "refused", code: "pairing-unknown" });

  expect(devices.pendingOffers()).toHaveLength(1);

  await devices.authenticate(wrong);

  expect(devices.pendingOffers()).toEqual([]);
  expect(changes.at(-1)?.status).toBe("locked");
  expect(closed).toEqual([started.offer.id]);
  expect(await devices.authenticate(started.shortCode)).toEqual({
    kind: "refused",
    code: "pairing-locked",
  });

  expect(await devices.authenticate(started.secret)).toEqual({
    kind: "refused",
    code: "pairing-locked",
  });
});

test("two devices racing for one offer: only the first gets a token", async () => {
  const { devices } = registry();
  const started = devices.startPairing(offer, admin);
  const [first, second] = await Promise.allSettled([
    devices.pair(started.offer.id, phone),
    devices.pair(started.offer.id, phone),
  ]);

  expect(first.status).toBe("fulfilled");
  expect(second.status === "rejected" && second.reason.code).toBe("pairing-used");

  const paired = first.status === "fulfilled" ? first.value : null;

  expect(paired?.device).toMatchObject({
    scopes: ["read", "operate"],
    platform: { os: "ios", osVersion: "26.1" },
    lastSeenIp: "100.64.0.9",
    online: false,
  });

  expect(await devices.authenticate(paired?.token ?? "")).toMatchObject({
    kind: "device",
    scopes: ["read", "operate"],
  });
});

test("a connection can only delegate scopes it holds, and a device can only narrow them", async () => {
  const { devices } = registry();
  const reader: ConnectionAccess = { ...admin, transport: "tcp", scopes: ["read", "operate"] };

  expect(
    await thrownCode(() => devices.startPairing({ ...offer, scopes: ["terminal"] }, reader)),
  ).toBe("scope-not-delegable");

  const started = devices.startPairing({ ...offer, scopes: ["operate"] }, reader);

  expect(await code(devices.pair(started.offer.id, { ...phone, scopes: ["git"] }))).toBe(
    "scope-not-delegable",
  );

  expect((await devices.pair(started.offer.id, { ...phone, scopes: [] })).device.scopes).toEqual([
    "read",
  ]);
});

test("a revoked token is told apart from an unknown one", async () => {
  const { devices } = registry();
  const started = devices.startPairing(offer, admin);
  const paired = await devices.pair(started.offer.id, phone);

  await devices.revoke(paired.device.id);

  expect(await devices.authenticate(paired.token)).toEqual({ kind: "refused", code: "revoked" });
  expect(await devices.authenticate(`cdt_${"x".repeat(43)}`)).toEqual({
    kind: "refused",
    code: "token-refused",
  });

  expect(
    await devices.stillValid({ kind: "device", deviceId: paired.device.id, scopes: ["read"] }),
  ).toBe(false);
});
