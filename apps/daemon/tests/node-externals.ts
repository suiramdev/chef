import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// SAFETY: this is the daemon's own package.json, whose build script is a string we control.
const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { scripts: { build: string } };

const parseBuildExternals = (buildScript: string): string[] => {
  const modules: string[] = [];

  for (const [, moduleName] of buildScript.matchAll(/--external\s+(\S+)/g))
    if (!modules.includes(moduleName)) modules.push(moduleName);

  return modules;
};

export const daemonExternals = parseBuildExternals(manifest.scripts.build);

const piAiSharedWithExternalCodingAgent = "@earendil-works/pi-ai";

const testOnlyExternals = [piAiSharedWithExternalCodingAgent];

export const externalFlags = (...extra: string[]): string[] =>
  [...daemonExternals, ...testOnlyExternals, ...extra].flatMap((moduleName) => [
    "--external",
    moduleName,
  ]);

export const onlyExternal = (...moduleNames: string[]): string[] =>
  moduleNames.flatMap((moduleName) => ["--external", moduleName]);
