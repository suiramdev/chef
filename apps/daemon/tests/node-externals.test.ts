/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { externals } from "../tooling/build.mjs";
import { daemonExternals } from "./node-externals";

const testsDirectory = fileURLToPath(new URL(".", import.meta.url));

test("daemon tests take the external modules from the script that builds the daemon", async () => {
  const { scripts } = await Bun.file(path.join(testsDirectory, "..", "package.json")).json();
  const source = await Bun.file(path.join(testsDirectory, "..", "tooling", "build.mjs")).text();

  expect(scripts.build).toEndWith("bun tooling/build.mjs");
  expect(source).toContain("external: [...externals,");
  expect(daemonExternals).toBe(externals);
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
