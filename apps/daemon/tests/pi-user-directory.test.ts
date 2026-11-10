/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../src/shared/errors";

const Proof = Schema.Struct({
  failure: Schema.NullOr(Schema.String),
  plantedRan: Schema.Boolean,
  grep: Schema.String,
  find: Schema.String,
  pathEntries: Schema.Array(Schema.String),
  rg: Schema.String,
  userBin: Schema.String,
  chefBin: Schema.String,
  userAgentEntries: Schema.Array(Schema.String),
});

test("Pi neither runs nor puts on bash's PATH the rg and fd planted in ~/.pi/agent/bin; its managed bin folder is Chef's", async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-user-directory-")))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "pi-user-directory.mjs");
          const home = path.join(directory, "home");

          // SAFETY: the Pi SDK stays external; bundled, it can't find its own package data.
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/pi-user-directory.ts", import.meta.url)),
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
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          await mkdir(home);

          // SAFETY: a fresh Node process, so no earlier runtime has claimed Pi's agent directory; HOME is the temp one, and PI_OFFLINE keeps Pi from downloading rg or fd when the system has none.
          const { stdout } = await execute("node", [outfile], {
            env: { PATH: process.env.PATH ?? "", HOME: home, PI_OFFLINE: "1" },
            timeout: 60_000,
            maxBuffer: 1024 * 1024,
          });

          const proof = Schema.decodeUnknownSync(Schema.fromJsonString(Proof))(
            stdout.trim().split("\n").at(-1) ?? "",
          );

          expect(proof.failure).toBeNull();
          expect(proof.plantedRan).toBe(false);
          expect(proof.grep).not.toContain("planted");
          expect(proof.find).not.toContain("planted");
          expect(proof.pathEntries[0]).toBe(proof.chefBin);
          expect(proof.pathEntries).not.toContain(proof.userBin);
          expect(proof.rg).not.toStartWith(proof.userBin);
          expect(proof.userAgentEntries).toEqual(["bin"]);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 70_000);
