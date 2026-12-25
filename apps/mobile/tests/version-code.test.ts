/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { versionCode } from "../tooling/version-code.mjs";

test("every release installs over the ones before it", () => {
  const releases = [
    "0.0.0-pr",
    "0.2.1",
    "0.3.0-rc.1",
    "0.3.0-rc.2",
    "0.3.0",
    "0.3.1",
    "0.10.0",
    "1.0.0",
  ];

  const codes = releases.map(versionCode);

  expect(codes).toEqual(codes.toSorted((left, right) => left - right));
  expect(new Set(codes).size).toBe(codes.length);
});

test("a version Android can't number stops the build", () => {
  for (const version of ["0.3", "0.100.0", "0.3.0-rc.99"])
    expect(() => versionCode(version)).toThrow();
});
