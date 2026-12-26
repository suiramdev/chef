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
  countdown,
  deviceDetails,
  deviceKind,
  deviceStatus,
  initialChoice,
  initialPairing,
  listenerProblem,
  listenerSummary,
  networkOptions,
  offersAfter,
  pairingReducer,
  publicUrlProblem,
  reaches,
  revokeDescription,
  scopeOptions,
  stopListeningWarning,
  toggleScope,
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
  test("off names the detected overlay address it would use", () => {
    expect(listenerSummary(access(off))).toEqual({
      kind: "off",
      text: "Off. When on, Chef uses NetBird, detected on this Mac:",
      address: "100.92.41.17:8787",
    });
  });

  test("off without an overlay falls back to localhost behind a proxy", () => {
    const summary = listenerSummary(access({ ...off, candidates: [] }), "this computer");

    expect(summary).toEqual({
      kind: "off",
      text: "Off. When on, Chef listens on this computer for an https proxy:",
      address: "127.0.0.1:8787",
    });
  });

  test("listening reports the address", () => {
    expect(listenerSummary(access(listening))).toEqual({
      kind: "listening",
      address: "100.92.41.17:8787",
      fromEnvironment: false,
    });
  });

  test("CHEF_DAEMON_TCP wins and is reported as the source", () => {
    const summary = listenerSummary(access({ ...listening, source: "env" }));

    expect(summary.kind === "listening" && summary.fromEnvironment).toBe(true);
  });

  test("unreachable names the overlay that went down and since when", () => {
    const down: RemoteListener = {
      ...listening,
      state: "unreachable",
      unreachableSince: at(10, 21, 14, 20),
    };

    expect(listenerSummary(access(down))).toEqual({
      kind: "unreachable",
      text: "NetBird is down on this Mac: 100.92.41.17 is gone since 14:20.",
      network: "NetBird",
    });

    expect(listenerSummary(access({ ...down, candidates: [] }))).toEqual({
      kind: "unreachable",
      text: "The overlay network is down on this Mac: 100.92.41.17 is gone since 14:20.",
      network: "the overlay network",
    });
  });

  test("a daemon without pairing says so instead of offering to listen", () => {
    expect(listenerSummary({ ...access(off), supported: false }).kind).toBe("unsupported");
  });
});

describe("network options", () => {
  test("detected overlays are selectable, missing ones say they are not running", () => {
    const [netbird, tailscale, loopback, lan] = networkOptions(off);

    expect(netbird).toMatchObject({
      label: "NetBird",
      host: "100.92.41.17",
      badge: "Detected",
      selectable: true,
      description:
        "Interface wt0. Plain http is accepted here: traffic stays in the WireGuard tunnel.",
    });

    expect(tailscale).toMatchObject({ badge: "Not running", selectable: false, host: null });
    expect(loopback).toMatchObject({ host: "127.0.0.1", selectable: true });
    expect(lan).toMatchObject({ host: null, badge: "Not offered", selectable: false });
  });

  test("NetBird on a custom range is selectable and says the phone asks to confirm it", () => {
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
    expect(netbird?.description).toContain("The phone asks you to confirm");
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

  test("reaches shows the proxy URL for localhost and the overlay otherwise", () => {
    expect(reaches(listening)).toEqual({ address: "100.92.41.17:8787", via: "on NetBird" });
    expect(
      reaches({ ...listening, host: "127.0.0.1", publicUrl: "https://mac-maison.ts.net" }),
    ).toEqual({ address: "https://mac-maison.ts.net", via: "through the https proxy" });

    expect(reaches(off)).toBeNull();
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
      message:
        "Port 8787 is already in use on 100.92.41.17 (node, pid 48213). Pick another port, then turn listening on.",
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
    ).toBe("Port 8787 is already in use on 127.0.0.1. Pick another port, then turn listening on.");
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

describe("scopes", () => {
  test("read is always on and locked, git terminal and admin are sensitive", () => {
    const options = scopeOptions("mac-maison");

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

    expect(options.filter((option) => option.sensitive).map((option) => option.scope)).toEqual([
      "git",
      "terminal",
      "admin",
    ]);

    expect(options[3]?.description).toBe("Open a shell on mac-maison and run any command.");
  });

  test("the dialog starts with read and operate", () => {
    expect(initialPairing.scopes).toEqual(["read", "operate"]);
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

  test("a code moves from access to offer, expires on time and regenerates with the same access", () => {
    let state = pairingReducer(initialPairing, {
      type: "toggle-scope",
      scope: "terminal",
      checked: true,
    });

    state = pairingReducer(state, { type: "create" });
    state = pairingReducer(state, { type: "started", started });

    expect(state.stage).toBe("offer");

    state = pairingReducer(state, { type: "tick", now: Date.parse(offer.expiresAt) - 1 });

    expect(state.stage).toBe("offer");

    state = pairingReducer(state, { type: "tick", now: Date.parse(offer.expiresAt) });

    expect(state.stage).toBe("expired");

    state = pairingReducer(state, { type: "create" });

    expect(state).toEqual({ stage: "creating", scopes: ["read", "operate", "terminal"] });
  });

  test("a consumed code shows the connected device; changes for other codes are ignored", () => {
    const waiting = pairingReducer(
      pairingReducer(pairingReducer(initialPairing, { type: "create" }), {
        type: "started",
        started,
      }),
      {
        type: "change",
        change: { status: "consumed", offer: { ...offer, id: "other" }, device: iphone },
      },
    );

    expect(waiting.stage).toBe("offer");
    expect(
      pairingReducer(waiting, {
        type: "change",
        change: { status: "consumed", offer, device: iphone },
      }),
    ).toMatchObject({ stage: "connected", device: iphone });
  });

  test("a failed request keeps the chosen scopes", () => {
    const failed = pairingReducer(pairingReducer(initialPairing, { type: "create" }), {
      type: "failed",
      message: "nope",
    });

    expect(failed).toEqual({ stage: "failed", scopes: ["read", "operate"], message: "nope" });
  });

  test("pushed pairing changes keep the pending offers in step", () => {
    const other = { ...offer, id: "0b6d1f7e-2a9b-4c55-8d3e-222222222222" };

    expect(offersAfter([], { status: "created", offer })).toEqual([offer]);
    expect(offersAfter([offer, other], { status: "consumed", offer, device: iphone })).toEqual([
      other,
    ]);

    expect(offersAfter([offer], { status: "expired", offer })).toEqual([]);
    expect(
      pairingReducer(
        { stage: "offer", scopes: offer.scopes, started },
        {
          type: "change",
          change: { status: "created", offer },
        },
      ).stage,
    ).toBe("offer");
  });

  test("the QR has a four-module quiet zone", () => {
    const { size, path } = qrMatrix(started.link);

    expect(size).toBeGreaterThanOrEqual(29);
    expect(path.startsWith("M4 4h7")).toBe(true);
  });
});

describe("devices", () => {
  test("online and offline labels with last seen", () => {
    expect(deviceStatus(iphone, now)).toEqual({ online: true, text: "Online via 100.92.8.33" });
    expect(deviceDetails(ipad, now)).toEqual([
      "Last seen yesterday at 22:41",
      "iPadOS",
      "paired 3 Sep",
    ]);

    expect(deviceDetails(pixel, now)).toEqual(["Last seen 2 Oct", "Android 16", "paired 18 Sep"]);
    expect(deviceDetails(iphone, now)).toEqual([
      "Online via 100.92.8.33",
      "iOS",
      "paired today at 14:07",
    ]);

    expect(deviceStatus({ ...ipad, lastSeenAt: null }, now).text).toBe("Not connected yet");
  });

  test("icons follow the platform", () => {
    expect(deviceKind(iphone)).toBe("phone-island");
    expect(deviceKind(ipad)).toBe("tablet");
    expect(deviceKind(pixel)).toBe("phone");
    expect(deviceKind({ ...iphone, platform: null, clientKind: "desktop" })).toBe("computer");
  });

  test("revoking names what stops and what keeps running", () => {
    expect(revokeDescription(pixel, "mac-maison")).toBe(
      "Its token stops working now and its open connections close, terminal included. Missions keep running on mac-maison. To use this phone again, pair it again.",
    );

    expect(revokeDescription(ipad, "mac-maison")).toContain("To use this tablet again");
  });

  test("stopping listening warns only when devices are paired, and revokes nothing", () => {
    expect(stopListeningWarning([], "mac-maison")).toBeNull();
    expect(stopListeningWarning([iphone, ipad, pixel], "mac-maison")).toBe(
      "3 paired devices lose access to mac-maison, and iPhone de Romain is connected right now. They stay paired and reconnect when you turn this back on.",
    );

    expect(stopListeningWarning([ipad], "mac-maison")).toBe(
      "1 paired device loses access to mac-maison. It stays paired and reconnects when you turn this back on.",
    );
  });
});
