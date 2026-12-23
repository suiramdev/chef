import { randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

import type { Database, StoredDevice } from "@chef/database";
import {
  ClientKind,
  CommandScope,
  type Device,
  DevicePlatform,
  deviceTokenPrefix,
  type ErrorCode,
  type ErrorDetails,
  normalizeShortCode,
  type PairingChange,
  type PairingNetwork,
  type PairingOffer,
  pairingSecretPrefix,
  pairingTtlSeconds,
  shortCodeAlphabet,
} from "@chef/protocol";
import { Option, Schema } from "effect";

import { type ConnectionAccess, granted, type MemberIdentity, type RemoteIdentity } from "./access";
import { digest } from "./auth-config";
import type { Authentication, Refusal } from "./gate";

const retiredOfferMs = 10 * 60_000;
const seenThrottleMs = 60_000;

export const shortCodeAttempts = 5;

export class RemoteAccessError extends Error {
  override readonly name = "RemoteAccessError";

  constructor(
    message: string,
    readonly code: ErrorCode,
    readonly details?: ErrorDetails,
  ) {
    super(message);
  }
}

type OfferStatus = "pending" | "consuming" | "consumed" | "expired" | "cancelled" | "locked";

type OfferEntry = {
  readonly offer: PairingOffer;
  readonly secretDigest: Buffer;
  readonly codeDigest: Buffer;
  status: OfferStatus;
  failures: number;
  timer: ReturnType<typeof setTimeout> | null;
};

export type DeviceRegistryEvents = {
  readonly pairingChanged: (change: PairingChange) => void;
  readonly devicesChanged: () => void;
  readonly pairingClosed: (pairingId: string) => void;
  readonly deviceRevoked: (deviceId: string) => void;
  readonly connectedDevices: () => ReadonlySet<string>;
};

export type DeviceStore = Pick<
  Database,
  | "devices"
  | "deviceByTokenHash"
  | "createDevice"
  | "renameDevice"
  | "revokeDevice"
  | "markDeviceSeen"
>;

type PairingRefusal = Extract<ErrorCode, `pairing-${string}`>;

const decodeScope = Schema.decodeUnknownOption(CommandScope);
const decodeClientKind = Schema.decodeUnknownOption(ClientKind);
const decodePlatform = Schema.decodeUnknownOption(Schema.fromJsonString(DevicePlatform));
const encodePlatform = Schema.encodeSync(Schema.fromJsonString(DevicePlatform));

function storedScopes(scopes: ReadonlyArray<string>): ReadonlyArray<CommandScope> {
  return scopes.flatMap((scope) => Option.toArray(decodeScope(scope)));
}

function uniqueScopes(scopes: ReadonlyArray<CommandScope>): ReadonlyArray<CommandScope> {
  return CommandScope.literals.filter((scope) => scopes.includes(scope));
}

export function offeredScopes(
  scopes: ReadonlyArray<CommandScope> | undefined,
): ReadonlyArray<CommandScope> {
  return scopes && scopes.length > 0
    ? uniqueScopes(["read", ...scopes])
    : uniqueScopes(["read", "operate"]);
}

function refusal(status: OfferStatus): PairingRefusal {
  if (status === "expired") return "pairing-expired";
  if (status === "cancelled") return "pairing-cancelled";
  if (status === "locked") return "pairing-locked";

  return "pairing-used";
}

export const refusalMessages: Record<PairingRefusal, string> = {
  "pairing-unknown": "This pairing code isn't known to this environment.",
  "pairing-expired": "This pairing code has expired. Start a new pairing.",
  "pairing-used": "This pairing code was already used. Start a new pairing.",
  "pairing-cancelled": "This pairing was cancelled. Start a new pairing.",
  "pairing-locked": "Too many wrong codes were tried. Start a new pairing.",
};

function looksLikeShortCode(bearer: string): boolean {
  return bearer.length <= 9 && normalizeShortCode(bearer) !== null;
}

function newShortCode(): string {
  const chars = Array.from(
    { length: 8 },
    () => shortCodeAlphabet[randomInt(shortCodeAlphabet.length)],
  );

  return `${chars.slice(0, 4).join("")}-${chars.slice(4).join("")}`;
}

export class DeviceRegistry {
  private readonly offers = new Map<string, OfferEntry>();
  private readonly bySecret = new Map<string, string>();
  private readonly byCode = new Map<string, string>();

  constructor(
    private readonly store: DeviceStore,
    private readonly events: DeviceRegistryEvents,
  ) {}

  pendingOffers(): ReadonlyArray<PairingOffer> {
    return [...this.offers.values()]
      .filter((entry) => entry.status === "pending")
      .map((entry) => entry.offer);
  }

  pendingOffer(pairingId: string): PairingOffer {
    const entry = this.offers.get(pairingId);

    if (!entry) throw new RemoteAccessError(refusalMessages["pairing-unknown"], "pairing-unknown");

    this.expireIfDue(entry);

    if (entry.status !== "pending") {
      const code = refusal(entry.status);

      throw new RemoteAccessError(refusalMessages[code], code);
    }

    return entry.offer;
  }

  startPairing(
    input: {
      readonly scopes: ReadonlyArray<CommandScope> | undefined;
      readonly deviceName: string | null;
      readonly ttlSeconds: number | undefined;
      readonly url: string;
      readonly network: PairingNetwork;
    },
    delegator: ConnectionAccess,
  ): { offer: PairingOffer; secret: string; shortCode: string; link: string } {
    const ttlSeconds = input.ttlSeconds ?? pairingTtlSeconds.default;

    if (
      !Number.isInteger(ttlSeconds) ||
      ttlSeconds < pairingTtlSeconds.min ||
      ttlSeconds > pairingTtlSeconds.max
    )
      throw new RemoteAccessError(
        `A pairing lasts between ${pairingTtlSeconds.min} seconds and ${pairingTtlSeconds.max / 60} minutes.`,
        "invalid-ttl",
      );

    const scopes = offeredScopes(input.scopes);

    if (!scopes.every((scope) => granted(delegator, scope)))
      throw new RemoteAccessError(
        "A pairing can only delegate scopes this connection holds.",
        "scope-not-delegable",
      );

    const secret = pairingSecretPrefix + randomBytes(32).toString("base64url");
    let shortCode = newShortCode();

    while (this.byCode.has(digest(shortCode).toString("hex"))) shortCode = newShortCode();

    const now = Date.now();
    const offer: PairingOffer = {
      id: randomUUID(),
      deviceName: input.deviceName?.trim() || null,
      scopes,
      url: input.url,
      network: input.network,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlSeconds * 1000).toISOString(),
    };

    const entry: OfferEntry = {
      offer,
      secretDigest: digest(secret),
      codeDigest: digest(shortCode),
      status: "pending",
      failures: 0,
      timer: null,
    };

    this.offers.set(offer.id, entry);
    this.bySecret.set(entry.secretDigest.toString("hex"), offer.id);
    this.byCode.set(entry.codeDigest.toString("hex"), offer.id);
    this.arm(entry);
    this.events.pairingChanged({ status: "created", offer });

    return {
      offer,
      secret,
      shortCode,
      link: `chef://pair?env=${encodeURIComponent(offer.url)}#${encodeURIComponent(secret)}`,
    };
  }

  cancelPairing(pairingId: string): void {
    const entry = this.offers.get(pairingId);

    if (!entry || entry.status !== "pending")
      throw new RemoteAccessError(
        "This pairing is no longer waiting for a device.",
        entry ? refusal(entry.status) : "pairing-unknown",
      );

    this.finish(entry, { status: "cancelled", offer: entry.offer });
  }

  cancelAll(): void {
    for (const entry of this.offers.values())
      if (entry.status === "pending")
        this.finish(entry, { status: "cancelled", offer: entry.offer });
  }

  async authenticate(bearer: string): Promise<Authentication> {
    if (bearer.startsWith(pairingSecretPrefix))
      return this.offerIdentity(this.bySecret, digest(bearer), "secretDigest");

    if (looksLikeShortCode(bearer)) {
      const code = normalizeShortCode(bearer) ?? "";
      const identity = this.offerIdentity(this.byCode, digest(code), "codeDigest");

      if (identity.kind === "refused" && identity.code === "pairing-unknown") this.wrongCode();

      return identity;
    }

    const device = await this.store.deviceByTokenHash(digest(bearer).toString("hex"));

    if (!device) return { kind: "refused", code: "token-refused" };
    if (device.revokedAt !== null) return { kind: "refused", code: "revoked" };

    return { kind: "device", deviceId: device.id, scopes: storedScopes(device.scopes) };
  }

  async stillValid(identity: Exclude<RemoteIdentity, MemberIdentity>): Promise<boolean> {
    if (identity.kind === "token") return true;

    if (identity.kind === "pairing") {
      const entry = this.offers.get(identity.pairingId);

      if (entry) this.expireIfDue(entry);

      return entry?.status === "pending";
    }

    return (await this.store.devices()).some(
      (device) => device.id === identity.deviceId && device.revokedAt === null,
    );
  }

  async pair(
    pairingId: string,
    input: {
      readonly deviceName: string;
      readonly scopes: ReadonlyArray<CommandScope> | undefined;
      readonly clientKind: ClientKind | null;
      readonly platform: DevicePlatform | undefined;
      readonly ip: string | null;
    },
  ): Promise<{ device: Device; token: string }> {
    const offer = this.pendingOffer(pairingId);
    const entry = this.offers.get(offer.id);

    if (!entry) throw new RemoteAccessError(refusalMessages["pairing-unknown"], "pairing-unknown");

    const scopes = input.scopes ? uniqueScopes(["read", ...input.scopes]) : offer.scopes;

    if (!scopes.every((scope) => offer.scopes.includes(scope)))
      throw new RemoteAccessError(
        "A device can narrow the scopes it was offered, never widen them.",
        "scope-not-delegable",
      );

    entry.status = "consuming";

    if (entry.timer) clearTimeout(entry.timer);

    const token = deviceTokenPrefix + randomBytes(32).toString("base64url");
    const now = new Date().toISOString();
    const stored: StoredDevice = {
      id: randomUUID(),
      name: offer.deviceName ?? input.deviceName.trim(),
      scopes,
      clientKind: input.clientKind,
      platform: input.platform ? encodePlatform(input.platform) : null,
      createdAt: now,
      lastSeenAt: now,
      lastSeenIp: input.ip,
      revokedAt: null,
    };

    await this.store.createDevice(stored, digest(token).toString("hex")).catch((cause: unknown) => {
      entry.status = "pending";
      this.arm(entry);

      throw cause;
    });

    const device = this.project(stored, new Set());
    this.finish(entry, { status: "consumed", offer, device });
    this.events.devicesChanged();

    return { device, token };
  }

  async devices(): Promise<ReadonlyArray<Device>> {
    const connected = this.events.connectedDevices();

    return (await this.store.devices()).map((device) => this.project(device, connected));
  }

  async rename(deviceId: string, name: string): Promise<void> {
    if (!(await this.store.renameDevice(deviceId, name)))
      throw new RemoteAccessError("This device is no longer paired.", "device-unknown");

    this.events.devicesChanged();
  }

  async revoke(deviceId: string): Promise<void> {
    if (!(await this.store.revokeDevice(deviceId)))
      throw new RemoteAccessError("This device is no longer paired.", "device-unknown");

    this.events.deviceRevoked(deviceId);
    this.events.devicesChanged();
  }

  async markSeen(deviceId: string, ip: string | null): Promise<void> {
    const now = Date.now();

    await this.store.markDeviceSeen(deviceId, {
      at: new Date(now).toISOString(),
      ip,
      unseenSince: new Date(now - seenThrottleMs).toISOString(),
    });
  }

  close(): void {
    for (const entry of this.offers.values()) if (entry.timer) clearTimeout(entry.timer);

    this.offers.clear();
    this.bySecret.clear();
    this.byCode.clear();
  }

  private offerIdentity(
    index: ReadonlyMap<string, string>,
    presented: Buffer,
    field: "secretDigest" | "codeDigest",
  ): Authentication {
    const entry = this.offers.get(index.get(presented.toString("hex")) ?? "");

    if (!entry || !timingSafeEqual(entry[field], presented))
      return { kind: "refused", code: "pairing-unknown" };

    this.expireIfDue(entry);

    return entry.status === "pending"
      ? { kind: "pairing", pairingId: entry.offer.id }
      : { kind: "refused", code: refusal(entry.status) satisfies Refusal };
  }

  private wrongCode(): void {
    for (const entry of this.offers.values()) {
      if (entry.status !== "pending") continue;
      entry.failures += 1;

      if (entry.failures >= shortCodeAttempts)
        this.finish(entry, { status: "locked", offer: entry.offer });
    }
  }

  private project(device: StoredDevice, connected: ReadonlySet<string>): Device {
    return {
      id: device.id,
      name: device.name,
      scopes: storedScopes(device.scopes),
      clientKind: Option.getOrNull(decodeClientKind(device.clientKind)),
      platform: device.platform === null ? null : Option.getOrNull(decodePlatform(device.platform)),
      createdAt: device.createdAt,
      lastSeenAt: device.lastSeenAt,
      lastSeenIp: device.lastSeenIp,
      online: connected.has(device.id),
    };
  }

  private arm(entry: OfferEntry): void {
    const remaining = Date.parse(entry.offer.expiresAt) - Date.now();
    entry.timer = setTimeout(() => this.expireIfDue(entry), Math.max(0, remaining));
    entry.timer.unref();
  }

  private expireIfDue(entry: OfferEntry): void {
    if (entry.status === "pending" && Date.parse(entry.offer.expiresAt) <= Date.now())
      this.finish(entry, { status: "expired", offer: entry.offer });
  }

  private finish(entry: OfferEntry, change: Exclude<PairingChange, { status: "created" }>): void {
    entry.status = change.status;

    if (entry.timer) clearTimeout(entry.timer);

    entry.timer = setTimeout(() => {
      this.offers.delete(entry.offer.id);
      this.bySecret.delete(entry.secretDigest.toString("hex"));
      this.byCode.delete(entry.codeDigest.toString("hex"));
    }, retiredOfferMs);

    entry.timer.unref();

    if (change.status !== "consumed") this.events.pairingClosed(entry.offer.id);

    this.events.pairingChanged(change);
  }
}
