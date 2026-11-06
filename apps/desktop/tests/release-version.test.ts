/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { releaseNumber } from "../src/renderer/pages/settings/lib/tools";

describe("CLI release versions", () => {
  test.each([
    ["1.3.0", "1.3.0"],
    ["git version 2.47.1", "2.47.1"],
    ["gh version 2.63.0 (2024-11-27)", "2.63.0"],
    ["1.19.3", "1.19.3"],
    ["glab 1.36.0 (2024-01-18)", "1.36.0"],
    ["v1.0.0-beta.2", "1.0.0-beta.2"],
  ])("%p reads as %p", (output, version) => {
    expect(releaseNumber(output)).toBe(version);
  });

  test("output without a release number has none", () => {
    expect(releaseNumber("fake-agent")).toBeUndefined();
    expect(releaseNumber(null)).toBeUndefined();
  });
});
