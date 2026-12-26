/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { qrMatrix } from "../src/renderer/pages/settings/lib/qr";
import {
  type Device,
  type PairingOffer,
  type PairingStarted,
  type RemoteAccess,
  type RemoteListener,
  RemoteAccessError,
  accessKey,
  accessSummary,
  countdown,
  deviceKind,
  deviceStatus,
  initialChoice,
  initialPairing,
  listenerProblem,
  listenerSummary,
  networkOptions,
  offersAfter,
  pairingReducer,
  pairingRequirement,
  publicUrlProblem,
  reachedAddress,
  removeDescription,
  scopeOptions,
  stopConnectionsWarning,
  toggleScope,
  unreachableMessage,
} from "../src/renderer/pages/settings/model/devices";

const at = (month: number, day: number, hour: number, minute: number) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

const now = Date.parse(at(10, 21, 14, 30));

const off: RemoteListener = {
  state: "off",
  unreachableSince: null,
  host: null,
  port: null,
  publicUrl: null,
  url: null,
  source: null,
  saved: null,
  staticToken: false,
  candidates: [
    {
      host: "100.92.41.17",
      kind: "overlay",
      network: "netbird",
      interfaceName: "wt0",
      label: "wt0 (100.92.41.17, NetBird)",
    },
    { host: "127.0.0.1", kind: "loopback", network: null, interfaceName: null, label: "loopback" },
  ],
};

const listening: RemoteListener = {
  ...off,
  state: "listening",
  host: "100.92.41.17",
  port: 8787,
  url: "http://100.92.41.17:8787",
  source: "settings",
  saved: { host: "100.92.41.17", port: 8787, publicUrl: null, enabled: true },
};

const access = (listener: RemoteListener, devices: ReadonlyArray<Device> = []): RemoteAccess => ({
  supported: true,
  listener,
  offers: [],
  devices,
});

const iphone: Device = {
  id: "8f0c4a52-7f39-4a6b-9a4c-5d5a8a8e0001",
  name: "iPhone de Romain",
  scopes: ["read", "operate"],
  clientKind: "mobile",
  platform: { os: "ios", model: "iPhone" },
  createdAt: at(10, 21, 14, 7),
  lastSeenAt: at(10, 21, 14, 7),
  lastSeenIp: "100.92.8.33",
  online: true,
};

const ipad: Device = {
  ...iphone,
  id: "8f0c4a52-7f39-4a6b-9a4c-5d5a8a8e0002",
  name: "iPad de Romain",
  scopes: ["read"],
  platform: { os: "ios", model: "iPad" },
  createdAt: at(9, 3, 10, 0),
  lastSeenAt: at(10, 20, 22, 41),
  online: false,
};

const pixel: Device = {
  ...iphone,
  id: "8f0c4a52-7f39-4a6b-9a4c-5d5a8a8e0003",
  name: "Pixel 8 (test)",
  scopes: ["read", "operate", "terminal"],
  platform: { os: "android", osVersion: "16", model: "Pixel 8" },
  createdAt: at(9, 18, 10, 0),
  lastSeenAt: at(10, 2, 18, 0),
  online: false,
};

const offer: PairingOffer = {
  id: "0b6d1f7e-2a9b-4c55-8d3e-111111111111",
  deviceName: null,
  scopes: ["read", "operate"],
  url: "http://100.92.41.17:8787",
  network: "overlay-netbird",
  createdAt: at(10, 21, 14, 30),
  expiresAt: at(10, 21, 14, 35),
};

const started: PairingStarted = {
  offer,
  shortCode: "7KQM-4XPD",
  link: "chef://pair?env=http%3A%2F%2F100.92.41.17%3A8787#cps_secret",
};

describe("listener summary", () => {
  test("off says who can still use Chef", () => {
    expect(listenerSummary(access(off))).toEqual({
      kind: "off",
      text: "Off. Only this Mac can use Chef here.",
    });
  });

  test("listening reports the address devices open", () => {
    expect(listenerSummary(access(listening)).text).toBe("On, at 100.92.41.17:8787.");
    expect(
      listenerSummary(
        access({ ...listening, host: "127.0.0.1", publicUrl: "https://mac-maison.ts.net" }),
      ).text,
    ).toBe("On, at https://mac-maison.ts.net.");
  });

  test("unreachable names the network that went down and since when", () => {
    const down: RemoteListener = {
      ...listening,
      state: "unreachable",
      unreachableSince: at(10, 21, 14, 20),
    };

    const unknown = { ...down, candidates: [] };

    expect(listenerSummary(access(down)).text).toBe("On, but NetBird isn't running on this Mac.");
    expect(unreachableMessage(down)).toBe(
      "NetBird stopped at 14:20. Chef resumes by itself when it's back.",
    );

    expect(listenerSummary(access(unknown)).text).toBe(
      "On, but 100.92.41.17 isn't available on this Mac.",
    );

    expect(unreachableMessage(unknown)).toBe(
      "The network stopped at 14:20. Chef resumes by itself when it's back.",
    );
  });

  test("a daemon without pairing says so instead of offering to listen", () => {
    expect(listenerSummary({ ...access(off), supported: false }).kind).toBe("unsupported");
  });
});

describe("network options", () => {
  test("detected overlays are selectable, missing ones say they are not running", () => {
    const [netbird, tailscale, loopback] = networkOptions(off);

    expect(netbird).toMatchObject({
      label: "NetBird",
      host: "100.92.41.17",
      badge: "Detected",
      selectable: true,
      description: "Encrypted. The other device needs NetBird too, on the same network.",
    });

    expect(tailscale).toMatchObject({ badge: "Not running", selectable: false, host: null });
    expect(loopback).toMatchObject({ host: "127.0.0.1", selectable: true });
  });

  test("NetBird on a custom range is selectable and says the other device asks to confirm it", () => {
    const listener: RemoteListener = {
      ...off,
      candidates: [
        {
          host: "10.99.1.20",
          kind: "overlay",
          network: "netbird",
          interfaceName: "utun100",
          label: "utun100 (10.99.1.20, NetBird)",
        },
      ],
    };

    const [netbird, tailscale] = networkOptions(listener);

    expect(netbird).toMatchObject({ host: "10.99.1.20", badge: "Detected", selectable: true });
    expect(netbird?.description).toContain("asks you to confirm that 10.99.1.20");
    expect(netbird?.reach).toContain("asks you to confirm that 10.99.1.20");
    expect(
      pairingRequirement({ ...listener, state: "listening", host: "10.99.1.20" }, "this Mac"),
    ).toBe(
      "The other device must be on your NetBird network. It asks you to confirm that 10.99.1.20 is your NetBird address.",
    );

    expect(tailscale?.badge).toBe("Not running");
    expect(initialChoice(listener).option).toBe("netbird");
  });

  test("the saved choice wins over detection when listening is off", () => {
    expect(
      initialChoice({
        ...off,
        saved: { host: "127.0.0.1", port: 9000, publicUrl: "https://m.ts.net", enabled: false },
      }),
    ).toEqual({ option: "loopback", port: 9000, publicUrl: "https://m.ts.net" });
  });

  test("the address to type is the https one behind a proxy and the overlay otherwise", () => {
    const proxied = { ...listening, host: "127.0.0.1", publicUrl: "https://mac-maison.ts.net" };

    expect(reachedAddress(listening)).toBe("100.92.41.17:8787");
    expect(pairingRequirement(listening, "this Mac")).toBe(
      "The other device must be on your NetBird network.",
    );

    expect(reachedAddress(proxied)).toBe("https://mac-maison.ts.net");
    expect(pairingRequirement({ ...proxied, publicUrl: null }, "this Mac")).toContain(
      "Only apps on this Mac can use this code",
    );

    expect(reachedAddress(off)).toBeNull();
  });
});

describe("addresses and errors", () => {
  test("plain http outside an overlay is refused before a code exists", () => {
    expect(publicUrlProblem("http://mac-maison.home.arpa")).toContain(
      "A phone refuses plain http outside NetBird, Tailscale or localhost",
    );

    expect(publicUrlProblem("https://mac-maison.home.arpa")).toBeNull();
    expect(publicUrlProblem("http://100.92.41.17:8787")).toContain("must use https");
    expect(publicUrlProblem("http://mac.tail1234.ts.net")).toContain("must use https");
    expect(publicUrlProblem("mac-maison")).toContain("Enter a full URL");
  });

  test("port in use sits on the port with the holding process", () => {
    expect(
      listenerProblem(
        new RemoteAccessError("Port in use", "port-in-use", {
          kind: "port-in-use",
          host: "100.92.41.17",
          port: 8787,
          pid: 48213,
          processName: "node",
        }),
      ),
    ).toEqual({
      field: "port",
      message: "node (pid 48213) already uses port 8787. Choose another one.",
    });
  });

  test("port in use without a known holder stays readable", () => {
    expect(
      listenerProblem(
        new RemoteAccessError("Port in use", "port-in-use", {
          kind: "port-in-use",
          host: "127.0.0.1",
          port: 8787,
          pid: null,
          processName: null,
        }),
      ).message,
    ).toBe("Another app already uses port 8787. Choose another one.");
  });

  test("unsafe address from the daemon sits on the URL field", () => {
    expect(listenerProblem(new RemoteAccessError("unsafe", "unsafe-address")).field).toBe(
      "publicUrl",
    );
  });

  test("unknown failures keep their message on the listener", () => {
    expect(listenerProblem(new Error("The local service isn't responding"))).toEqual({
      field: "listener",
      message: "The local service isn't responding",
    });
  });
});

describe("access", () => {
  test("read is always on and locked", () => {
    const options = scopeOptions("this Mac");

    expect(options.map((option) => option.scope)).toEqual([
      "read",
      "operate",
      "git",
      "terminal",
      "admin",
    ]);

    expect(options.filter((option) => option.locked).map((option) => option.scope)).toEqual([
      "read",
    ]);
  });

  test("scopes read as one choice, whatever their order", () => {
    expect(accessSummary(["read"])).toBe("Can only read");
    expect(accessSummary(["operate", "read"])).toBe("Can read and operate");
    expect(accessSummary(["admin", "terminal", "git", "operate", "read"])).toBe("Full access");
    expect(accessKey(["read", "terminal"])).toBe("custom");
    expect(accessSummary(["read", "admin"])).toBe("Custom access: read, settings");
  });

  test("every device starts with read and operate", () => {
    expect(accessKey(initialPairing().access)).toBe("operate");
  });

  test("changing a device's access starts from what it has", () => {
    expect(initialPairing(ipad).access).toEqual(["read"]);
  });

  test("unchecking read keeps it and toggles stay in canonical order", () => {
    expect(toggleScope(["read", "operate"], "read", false)).toEqual(["read", "operate"]);
    expect(toggleScope(["read"], "terminal", true)).toEqual(["read", "terminal"]);
    expect(toggleScope(["read", "terminal"], "operate", true)).toEqual([
      "read",
      "operate",
      "terminal",
    ]);
  });
});

describe("pairing", () => {
  test("countdown runs from 5:00 to expiry", () => {
    const start = Date.parse(offer.createdAt);

    expect(countdown(offer, start)).toEqual({ label: "5:00", fraction: 1, expired: false });
    expect(countdown(offer, start + 23_000).label).toBe("4:37");
    expect(countdown(offer, start + 299_500).label).toBe("0:01");
    expect(countdown(offer, start + 300_000)).toEqual({
      label: "0:00",
      fraction: 0,
      expired: true,
    });
  });

  const create = { type: "create", scopes: ["read", "terminal"] } as const;

  const waiting = pairingReducer(pairingReducer(initialPairing(), create), {
    type: "started",
    started,
  });

  test("a code expires on time and a new one keeps the same access", () => {
    expect(waiting.step.stage).toBe("offer");

    const early = Date.parse(offer.expiresAt) - 1;

    expect(pairingReducer(waiting, { type: "tick", now: early }).step.stage).toBe("offer");

    const expired = pairingReducer(waiting, { type: "tick", now: early + 1 });

    expect(expired.step.stage).toBe("expired");
    expect(expired.access).toEqual(["read", "terminal"]);
  });

  test("a consumed code shows the connected device; changes for other codes are ignored", () => {
    const other = pairingReducer(waiting, {
      type: "change",
      change: { status: "consumed", offer: { ...offer, id: "other" }, device: iphone },
    });

    expect(other.step.stage).toBe("offer");
    expect(
      pairingReducer(other, {
        type: "change",
        change: { status: "consumed", offer, device: iphone },
      }).step,
    ).toEqual({ stage: "connected", device: iphone });
  });

  test("a failed request keeps the chosen access", () => {
    const failed = pairingReducer(pairingReducer(initialPairing(), create), {
      type: "failed",
      message: "nope",
    });

    expect(failed.step).toEqual({ stage: "failed", message: "nope" });
    expect(failed.access).toEqual(["read", "terminal"]);
  });

  test("pushed pairing changes keep the pending offers in step", () => {
    const other = { ...offer, id: "0b6d1f7e-2a9b-4c55-8d3e-222222222222" };

    expect(offersAfter([], { status: "created", offer })).toEqual([offer]);
    expect(offersAfter([offer, other], { status: "consumed", offer, device: iphone })).toEqual([
      other,
    ]);

    expect(offersAfter([offer], { status: "expired", offer })).toEqual([]);
  });

  test("the QR has a four-module quiet zone", () => {
    const { size, path } = qrMatrix(started.link);

    expect(size).toBeGreaterThanOrEqual(29);
    expect(path.startsWith("M4 4h7")).toBe(true);
  });
});

describe("devices", () => {
  test("online and offline labels with last seen", () => {
    expect(deviceStatus(iphone, now)).toEqual({ online: true, text: "Online" });
    expect(deviceStatus(ipad, now).text).toBe("Last seen yesterday at 22:41");
    expect(deviceStatus(pixel, now).text).toBe("Last seen 2 Oct");
    expect(deviceStatus({ ...ipad, lastSeenAt: null }, now).text).toBe("Not connected yet");
  });

  test("icons follow the platform", () => {
    expect(deviceKind(iphone)).toBe("phone");
    expect(deviceKind(ipad)).toBe("tablet");
    expect(deviceKind(pixel)).toBe("phone");
    expect(deviceKind({ ...iphone, platform: null, clientKind: "desktop" })).toBe("computer");
  });

  test("removing names what stops and what keeps running", () => {
    expect(removeDescription("this Mac")).toBe(
      "It loses access to this Mac now. Missions keep running here. To use it again, pair it again.",
    );
  });

  test("turning connections off warns only when devices are paired", () => {
    expect(stopConnectionsWarning([])).toBeNull();
    expect(stopConnectionsWarning([iphone, ipad, pixel])).toBe(
      "iPhone de Romain is connected and will be cut off. All 3 devices stay paired and connect again when you turn this back on.",
    );

    expect(stopConnectionsWarning([ipad])).toBe(
      "Your device stays paired and connects again when you turn this back on.",
    );
  });
});
