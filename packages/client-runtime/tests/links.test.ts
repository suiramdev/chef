/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { normalizeShortCode } from "@chef/protocol";

import {
  confirmableNetbirdHost,
  normalizeEnvironmentUrl,
  pairingLink,
  pairingSecretLink,
  parseOverlayDomains,
  parsePairingLink,
  parsePairLink,
  routeSendsTokenInClear,
  trustedOverlays,
  missionLink,
  webSocketUrl,
} from "../src/links";

test("a pairing link keeps its secret in the fragment and round-trips", () => {
  const route = { url: "http://100.101.102.103:8787", token: "s3cr3t/with+chars" };
  const link = pairingLink(route);

  expect(link.split("#")[0]).not.toContain("s3cr3t");
  expect(parsePairingLink(link)).toEqual(route);
});

test("a one-time pairing secret is told apart from a static token", () => {
  const secret = `cps_${"a".repeat(43)}`;
  const link = pairingSecretLink({ url: "https://vps.tail1234.ts.net", secret });

  expect(link).toBe(`chef://pair?env=https%3A%2F%2Fvps.tail1234.ts.net#${secret}`);
  expect(parsePairLink(link)).toEqual({
    kind: "secret",
    url: "https://vps.tail1234.ts.net",
    secret,
  });

  expect(parsePairingLink(link)).toBeNull();
  expect(parsePairLink("chef://pair?env=http%3A%2F%2F127.0.0.1%3A8787#static-token")).toEqual({
    kind: "token",
    url: "http://127.0.0.1:8787",
    token: "static-token",
  });

  expect(parsePairLink("chef://pair?env=http://host:1#%E0%A4%A")).toBeNull();
});

test("malformed pairing links are rejected", () => {
  expect(parsePairingLink("chef://pair?env=http://host:1")).toBeNull();
  expect(parsePairingLink("https://pair?env=http://host:1#x")).toBeNull();
  expect(parsePairingLink("chef://pair?env=ftp://host#x")).toBeNull();
});

test("environment addresses are normalised to an origin", () => {
  expect(normalizeEnvironmentUrl("vps.tail1234.ts.net:8787")).toBe(
    "http://vps.tail1234.ts.net:8787",
  );

  expect(normalizeEnvironmentUrl("https://vps.tail1234.ts.net/")).toBe(
    "https://vps.tail1234.ts.net",
  );

  expect(normalizeEnvironmentUrl("  ")).toBeNull();
});

test("websocket urls carry the ticket, never the token", () => {
  expect(webSocketUrl("https://vps.ts.net", "abc")).toBe("wss://vps.ts.net/?ticket=abc");
});

test("plain http is accepted on loopback, the 100.64/10 overlay range and overlay domains", () => {
  const clear = (url: string, domains?: readonly string[]) =>
    routeSendsTokenInClear({ url, token: "t" }, domains);

  expect(clear("http://localhost:8787")).toBe(false);
  expect(clear("http://127.0.0.1:8787")).toBe(false);
  expect(clear("http://[::1]:8787")).toBe(false);
  expect(clear("http://100.64.0.2:8787")).toBe(false);
  expect(clear("http://100.127.255.254:8787")).toBe(false);
  expect(clear("http://100.128.0.1:8787")).toBe(true);
  expect(clear("http://100.63.0.1:8787")).toBe(true);
  expect(clear("http://vps.tail1234.ts.net:8787")).toBe(false);
  expect(clear("http://vps.netbird.cloud:8787")).toBe(false);
  expect(clear("http://evil-ts.net:8787")).toBe(true);
  expect(clear("http://vps.netbird.example.org:8787")).toBe(true);
  expect(clear("http://vps.netbird.example.org:8787", ["netbird.example.org"])).toBe(false);
  expect(clear("http://vps.netbird.example.org:8787", ["*.netbird.example.org"])).toBe(false);
  expect(clear("http://netbird.example.org.attacker.com", ["netbird.example.org"])).toBe(true);
});

test("overlay domains parse from a comma-separated setting", () => {
  expect(parseOverlayDomains(" a.example , ,b.example")).toEqual(["a.example", "b.example"]);
  expect(parseOverlayDomains(undefined)).toEqual([]);
});

test("plain http is only accepted silently on loopback and overlay hosts", () => {
  expect(routeSendsTokenInClear({ url: "http://100.88.1.2:8787", token: "t" })).toBe(false);
  expect(routeSendsTokenInClear({ url: "http://203.0.113.4:8787", token: "t" })).toBe(true);
  expect(routeSendsTokenInClear({ url: "https://203.0.113.4", token: "t" })).toBe(false);
});

test("mission deep links are scoped by environment", () => {
  expect(missionLink("env-1", "mission-1")).toBe("chef://env/env-1/mission/mission-1");
});

test("short codes accept lowercase, no dash, spaces and Crockford aliases", () => {
  expect(normalizeShortCode("7KQM-4XPD")).toBe("7KQM-4XPD");
  expect(normalizeShortCode("7kqm4xpd")).toBe("7KQM-4XPD");
  expect(normalizeShortCode(" 7kqm 4xpd ")).toBe("7KQM-4XPD");
  expect(normalizeShortCode("lOiO-0000")).toBe("1010-0000");
  expect(normalizeShortCode("7KQM-4XP")).toBeNull();
  expect(normalizeShortCode("7KQM-4XPU")).toBeNull();
  expect(normalizeShortCode("7KQM-4XPD-1")).toBeNull();
});

test("a private address needs a NetBird confirmation, for that address only", () => {
  const unsafe = (url: string, netbirdHost?: string) =>
    routeSendsTokenInClear({ url }, trustedOverlays({ url, netbirdHost }, []));

  expect(unsafe("http://10.99.1.20:8787")).toBe(true);
  expect(unsafe("http://10.99.1.20:8787", "10.99.1.20")).toBe(false);
  expect(unsafe("http://10.99.1.21:8787", "10.99.1.20")).toBe(true);
  expect(unsafe("http://203.0.113.4:8787", "203.0.113.4")).toBe(true);
  expect(confirmableNetbirdHost("http://172.32.0.1:8787")).toBeNull();
});
