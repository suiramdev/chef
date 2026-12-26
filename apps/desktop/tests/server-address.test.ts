/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { privateHttpHost } from "../src/renderer/pages/settings/model/server-address";

test("only plain http to a private address asks for a NetBird confirmation", () => {
  const link = `chef://pair?env=${encodeURIComponent("http://10.99.1.20:8787")}#7KQM-4XPD`;

  expect(privateHttpHost(link)).toBe("10.99.1.20");
  expect(privateHttpHost(" 10.99.1.20:8787 ")).toBe("10.99.1.20");
  expect(privateHttpHost("https://10.99.1.20")).toBeNull();
  expect(privateHttpHost("http://100.64.0.1:8787")).toBeNull();
  expect(privateHttpHost("")).toBeNull();
  expect(privateHttpHost("chef://pair?env=")).toBeNull();
});
