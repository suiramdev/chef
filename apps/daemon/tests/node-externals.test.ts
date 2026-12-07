/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { daemonExternals } from "./node-externals";

const testsDirectory = fileURLToPath(new URL(".", import.meta.url));

// SAFETY: this is the daemon's own package.json, whose build script is a string we control.
const buildScript = (
  JSON.parse(readFileSync(path.join(testsDirectory, "..", "package.json"), "utf8")) as {
    scripts: { build: string };
  }
).scripts.build;

const externalsInBuildScript = [...buildScript.matchAll(/--external\s+(\S+)/g)].map(
  (match) => match[1],
);

test("daemonExternals mirrors the --external modules in the daemon build script", () => {
  expect(daemonExternals).toEqual(externalsInBuildScript);
  expect(daemonExternals.length).toBeGreaterThan(0);
  expect(daemonExternals).toContain("better-sqlite3");
  expect(daemonExternals).toContain("node-pty");
});

test("no daemon test file outside node-externals.ts hand-writes an external build flag", () => {
  const flagLiteral = '"--external"';
  const owners = new Set(["node-externals.ts", "node-externals.test.ts"]);
  const offenders: string[] = [];

  const scan = (directory: string) => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);

      if (statSync(full).isDirectory()) {
        scan(full);

        continue;
      }

      const relative = path.relative(testsDirectory, full);

      if (owners.has(relative)) continue;
      if (readFileSync(full, "utf8").includes(flagLiteral)) offenders.push(relative);
    }
  };

  scan(testsDirectory);

  expect(
    offenders,
    `These files hand-write an external build flag; use externalFlags() from tests/node-externals.ts instead: ${offenders.join(", ")}`,
  ).toEqual([]);
});
