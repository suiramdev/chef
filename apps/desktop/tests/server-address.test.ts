/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  connectionLabel,
  needsAddress,
  privateHttpHost,
} from "../src/renderer/pages/settings/model/server-address";

test("only plain http to a private address asks for a NetBird confirmation", () => {
  const link = `chef://pair?env=${encodeURIComponent("http://10.99.1.20:8787")}#7KQM-4XPD`;

  expect(privateHttpHost(link)).toBe("10.99.1.20");
  expect(privateHttpHost(" 10.99.1.20:8787 ")).toBe("10.99.1.20");
  expect(privateHttpHost("https://10.99.1.20")).toBeNull();
  expect(privateHttpHost("http://100.64.0.1:8787")).toBeNull();
  expect(privateHttpHost("")).toBeNull();
  expect(privateHttpHost("chef://pair?env=")).toBeNull();
});

test("only a typed code asks for an address", () => {
  expect(needsAddress("")).toBe(false);
  expect(needsAddress("chef://pa")).toBe(false);
  expect(needsAddress("chef://pair?env=x#cps_1")).toBe(false);
  expect(needsAddress("7KQM-4XPD")).toBe(true);
});

test("the check step says what protects the connection", () => {
  expect(connectionLabel("https://chef.example.com")).toBe("Encrypted");
  expect(connectionLabel("http://100.92.41.17:8787")).toBe("Encrypted by your private network");
  expect(connectionLabel("http://10.99.1.20:8787")).toBe("Encrypted by NetBird");
  expect(connectionLabel("http://127.0.0.1:8787")).toBe("On this computer");
});
