/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { decodeRelease, isNewerVersion, releaseFile } from "../src/main/release-feed";

describe("isNewerVersion", () => {
  test.each([
    ["0.10.0", "0.9.0", true],
    ["0.3.0", "0.3.0", false],
    ["0.2.9", "0.3.0", false],
    ["0.3.0", "0.3.0-rc.1", true],
    ["0.3.0-rc.1", "0.3.0", false],
    ["0.3.0-rc.10", "0.3.0-rc.2", true],
    ["1.0.0", "0.99.99", true],
  ])("%p after %p is %p", (candidate, current, newer) => {
    expect(isNewerVersion(candidate, current)).toBe(newer);
  });
});

test.each([
  ["darwin", "arm64", "Chef-darwin-arm64.zip"],
  ["linux", "x64", "Chef-linux-x64.tar.gz"],
  ["win32", "x64", "Chef-win32-x64.zip"],
] as const)("Chef on %s-%s updates from %s", (platform, arch, file) => {
  expect(releaseFile(platform, arch)).toBe(file);
});

test("a release feed can't name a version or a checksum that isn't one", () => {
  const sha256 = "a".repeat(64);

  expect(
    decodeRelease(JSON.stringify({ version: "0.3.0", files: { "Chef-linux-x64.tar.gz": sha256 } })),
  ).toEqual({ version: "0.3.0", files: { "Chef-linux-x64.tar.gz": sha256 } });

  expect(() => decodeRelease(JSON.stringify({ version: "../0.3.0", files: {} }))).toThrow();
  expect(() =>
    decodeRelease(JSON.stringify({ version: "0.3.0", files: { "Chef.zip": "" } })),
  ).toThrow();
});
