/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../src/shared/errors";

const Measure = Schema.Struct({
  text: Schema.String,
  deltaRows: Schema.Number,
  appends: Schema.Number,
});

const Measured = Schema.Struct({ tokens: Schema.String, perDelta: Measure, coalesced: Measure });

test("a reply streamed as 200 token deltas persists in a handful of rows instead of 200", async () => {
  const execute = promisify(execFile);

  const measured = await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-delta-coalescing-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "delta-coalescing.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/delta-coalescing.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@napi-rs/keyring",
            "--external",
            "@earendil-works/pi-coding-agent",
            "--external",
            "@earendil-works/pi-ai",
            "--external",
            "@earendil-works/pi-mcp",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const { stdout } = await execute("node", [outfile], {
            timeout: 60_000,
            maxBuffer: 1024 * 1024,
          });

          return Schema.decodeUnknownSync(Schema.fromJsonString(Measured))(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

  process.stdout.write(
    `200 token deltas: ${measured.perDelta.deltaRows} delta rows (${measured.perDelta.appends} appends) one write per delta, ${measured.coalesced.deltaRows} (${measured.coalesced.appends} appends) coalesced.\n`,
  );

  expect(measured.perDelta.text).toBe(measured.tokens);
  expect(measured.coalesced.text).toBe(measured.tokens);
  expect(measured.perDelta.deltaRows).toBe(200);
  expect(measured.coalesced.deltaRows).toBeLessThanOrEqual(10);
  expect(measured.perDelta.appends - measured.coalesced.appends).toBe(
    measured.perDelta.deltaRows - measured.coalesced.deltaRows,
  );
}, 70_000);
