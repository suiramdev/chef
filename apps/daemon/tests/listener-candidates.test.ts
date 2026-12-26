/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { Result } from "effect";

import { RemoteAccessError } from "../src/remote/devices";
import {
  assertSafeAdvertisedUrl,
  isLoopbackHost,
  isOverlayAddress,
  listenerCandidates,
  pairingNetwork,
} from "../src/remote/network";

test("only overlay addresses and loopback are offered as listen addresses", () => {
  const candidates = listenerCandidates({
    lo: [
      { address: "127.0.0.1", family: "IPv4" },
      { address: "::1", family: "IPv6" },
    ],
    eth0: [
      { address: "192.168.1.20", family: "IPv4" },
      { address: "fe80::1", family: "IPv6" },
    ],
    eth1: [{ address: "203.0.113.7", family: "IPv4" }],
    docker0: [{ address: "172.17.0.1", family: "IPv4" }],
    tailscale0: [
      { address: "100.101.102.103", family: "IPv4" },
      { address: "fd7a:115c:a1e0::1", family: "IPv6" },
    ],
    wt0: [{ address: "100.64.0.1", family: "IPv4" }],
    cgnat: [
      { address: "100.63.255.255", family: "IPv4" },
      { address: "100.128.0.1", family: "IPv4" },
    ],
    gone: undefined,
  });

  expect(
    candidates.map(({ host, kind, network, interfaceName }) => [
      host,
      kind,
      network,
      interfaceName,
    ]),
  ).toEqual([
    ["100.101.102.103", "overlay", "tailscale", "tailscale0"],
    ["100.64.0.1", "overlay", "netbird", "wt0"],
    ["127.0.0.1", "loopback", null, null],
  ]);

  expect(candidates[0]?.label).toContain("tailscale0");
});

test("on macOS NetBird's utun100 is told apart from Tailscale's utun", () => {
  const interfaces = {
    utun4: [{ address: "100.101.102.103", family: "IPv4" as const }],
    utun100: [{ address: "100.92.41.17", family: "IPv4" as const }],
  };

  expect(listenerCandidates(interfaces).map(({ host, network }) => [host, network])).toEqual([
    ["100.101.102.103", "tailscale"],
    ["100.92.41.17", "netbird"],
    ["127.0.0.1", null],
  ]);
});

test("NetBird is offered on a custom private range, other private addresses are not", () => {
  const interfaces = {
    en0: [{ address: "10.0.0.5", family: "IPv4" as const }],
    utun5: [{ address: "10.8.0.2", family: "IPv4" as const }],
    utun100: [
      { address: "10.99.1.20", family: "IPv4" as const },
      { address: "fd00:1234::1", family: "IPv6" as const },
    ],
    wt0: [{ address: "203.0.113.7", family: "IPv4" as const }],
  };

  expect(listenerCandidates(interfaces).map(({ host, network }) => [host, network])).toEqual([
    ["10.99.1.20", "netbird"],
    ["127.0.0.1", null],
  ]);

  expect(pairingNetwork("http://10.99.1.20:8787", interfaces)).toBe("overlay-netbird");
  expect(() => assertSafeAdvertisedUrl("http://10.99.1.20:8787", [], interfaces)).not.toThrow();
  expect(() => assertSafeAdvertisedUrl("http://10.8.0.2:8787", [], interfaces)).toThrow();
  expect(() => assertSafeAdvertisedUrl("http://10.99.1.20:8787", [], {})).toThrow();
});

test("loopback is offered even without any overlay interface", () => {
  expect(listenerCandidates({}).map((candidate) => candidate.host)).toEqual(["127.0.0.1"]);
});

test("the overlay range is exactly 100.64.0.0/10", () => {
  expect(["100.64.0.0", "100.127.255.255", "100.100.1.1"].every(isOverlayAddress)).toBe(true);
  expect(["100.63.0.1", "100.128.0.1", "10.0.0.1", "0.0.0.0"].some(isOverlayAddress)).toBe(false);
  expect(["127.0.0.1", "127.8.0.1", "::1", "localhost"].every(isLoopbackHost)).toBe(true);
  expect(isLoopbackHost("0.0.0.0")).toBe(false);
});

test("pairing links name the network they travel on", () => {
  const interfaces = {
    tailscale0: [{ address: "100.101.102.103", family: "IPv4" as const }],
    wt0: [{ address: "100.64.0.1", family: "IPv4" as const }],
  };

  expect(
    [
      "http://100.101.102.103:8787",
      "http://100.64.0.1:8787",
      "http://100.70.0.1:8787",
      "https://vps.tail1234.ts.net",
      "https://peer.netbird.cloud",
      "https://chef.example.com",
      "http://127.0.0.1:8787",
      "http://192.168.1.4:8787",
    ].map((url) => pairingNetwork(url, interfaces)),
  ).toEqual([
    "overlay-tailscale",
    "overlay-netbird",
    "overlay",
    "overlay-tailscale",
    "overlay-netbird",
    "loopback-proxy",
    "localhost",
    "other",
  ]);
});

test("an advertised address that would send tokens in clear is refused", () => {
  const unsafe = (url: string, domains: readonly string[] = []) => {
    const checked = Result.try(() => assertSafeAdvertisedUrl(url, domains));

    return Result.isFailure(checked) && checked.failure instanceof RemoteAccessError
      ? checked.failure.code
      : null;
  };

  expect(unsafe("http://192.168.1.4:8787")).toBe("unsafe-address");
  expect(unsafe("http://chef.example.com")).toBe("unsafe-address");
  expect(unsafe("http://chef.corp.example", ["corp.example"])).toBeNull();
  expect(unsafe("http://100.64.0.1:8787")).toBeNull();
  expect(unsafe("http://127.0.0.1:8787")).toBeNull();
  expect(unsafe("https://chef.example.com")).toBeNull();
});
