import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { externals } from "../tooling/build.mjs";

export const daemonExternals: ReadonlyArray<string> = externals;

const piAiSharedWithExternalCodingAgent = "@earendil-works/pi-ai";

const testOnlyExternals = [piAiSharedWithExternalCodingAgent];

export const externalFlags = (...extra: string[]): string[] =>
  [...daemonExternals, ...testOnlyExternals, ...extra].flatMap((moduleName) => [
    "--external",
    moduleName,
  ]);

export const onlyExternal = (...moduleNames: string[]): string[] =>
  moduleNames.flatMap((moduleName) => ["--external", moduleName]);

export const buildDaemon = (outfile: string) =>
  promisify(execFile)(process.execPath, [
    fileURLToPath(new URL("../tooling/build.mjs", import.meta.url)),
    `--outfile=${outfile}`,
    ...testOnlyExternals.map((moduleName) => `--external=${moduleName}`),
  ]);
