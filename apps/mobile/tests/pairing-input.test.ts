/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  displayAddress,
  networkOf,
  readCredential,
  readScannedCode,
} from "../src/model/pairing-input";

const token = "t".repeat(32);

test("short codes accept lowercase, a missing dash and Crockford look-alikes", () => {
  expect(readCredential("7KQM-4XPD")).toEqual({ kind: "code", code: "7KQM-4XPD" });
  expect(readCredential(" 7kqm4xpd ")).toEqual({ kind: "code", code: "7KQM-4XPD" });
  expect(readCredential("iloo-LLOO")).toEqual({ kind: "code", code: "1100-1100" });
  expect(readCredential("7KQM-4XP")).toBeNull();
  expect(readCredential("7KQM-4XPU")).toBeNull();
});

test("the code field takes a short code, a one-time secret or a long token", () => {
  expect(readCredential("7kqm 4xpd")).toEqual({ kind: "code", code: "7KQM-4XPD" });
  expect(readCredential("cps_abc")).toEqual({ kind: "secret", secret: "cps_abc" });
  expect(readCredential(` ${token} `)).toEqual({ kind: "token", token });
  expect(readCredential("7KQM-4X")).toBeNull();
});

test("a scanned chef://pair link becomes a target, anything else is reported as read", () => {
  const link = `chef://pair?env=${encodeURIComponent("http://100.92.41.17:8787")}#7KQM-4XPD`;

  expect(readScannedCode(link)).toEqual({
    kind: "target",
    target: { url: "http://100.92.41.17:8787", credential: { kind: "code", code: "7KQM-4XPD" } },
  });

  expect(readScannedCode(`chef://pair?env=http%3A%2F%2Flocalhost%3A8787#${token}`)).toEqual({
    kind: "target",
    target: { url: "http://localhost:8787", credential: { kind: "token", token } },
  });

  const secret = `cps_${"s".repeat(32)}`;

  expect(
    readScannedCode(`chef://pair?env=${encodeURIComponent("http://100.92.41.17:8787")}#${secret}`),
  ).toEqual({
    kind: "target",
    target: { url: "http://100.92.41.17:8787", credential: { kind: "secret", secret } },
  });

  expect(readScannedCode("exp://100.92.41.17:8081")).toEqual({
    kind: "foreign",
    data: "exp://100.92.41.17:8081",
  });
});

test("routes are named after the network they use", () => {
  expect(networkOf("http://100.92.41.17:8787", [])).toBe("overlay");
  expect(networkOf("https://mac.netbird.cloud", [])).toBe("overlay-netbird");
  expect(networkOf("https://vps.tail1234.ts.net", [])).toBe("overlay-tailscale");
  expect(networkOf("http://mac.nb.example.org:8787", ["nb.example.org"])).toBe("overlay");
  expect(networkOf("http://127.0.0.1:8787", [])).toBe("localhost");
  expect(networkOf("https://chef.example.org", [])).toBe("other");
  expect(displayAddress("http://100.92.41.17:8787")).toBe("100.92.41.17:8787");
  expect(displayAddress("https://chef.example.org")).toBe("https://chef.example.org");
});

test("a confirmed private address is named NetBird", () => {
  expect(networkOf("http://10.99.1.20:8787", [])).toBe("overlay-netbird");
  expect(networkOf("https://10.99.1.20", [])).toBe("other");
});
