import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Schema } from "effect";

import { externalFlags } from "./node-externals";

const execute = promisify(execFile);
const decodeResult = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json));

async function runIn(
  directory: string,
  fixture: string,
  args: ReadonlyArray<string>,
): Promise<Schema.Json> {
  const outfile = path.join(directory, `${fixture}.mjs`);

  await execute(process.execPath, [
    "build",
    fileURLToPath(new URL(`./fixtures/${fixture}.ts`, import.meta.url)),
    "--target=node",
    "--format=esm",
    `--outfile=${outfile}`,
    ...externalFlags(),
  ]);

  await symlink(
    fileURLToPath(new URL("../../../node_modules", import.meta.url)),
    path.join(directory, "node_modules"),
    "dir",
  );

  const { stdout } = await execute("node", [outfile, ...args], {
    timeout: 60_000,
    maxBuffer: 1024 * 1024,
  });

  return decodeResult(stdout.trim().split("\n").at(-1));
}

export async function runNodeFixture(
  fixture: string,
  ...args: ReadonlyArray<string>
): Promise<Schema.Json> {
  const directory = await mkdtemp(path.join(tmpdir(), `chef-${fixture}-node-`));

  return runIn(directory, fixture, args).finally(() =>
    rm(directory, { recursive: true, force: true }),
  );
}
