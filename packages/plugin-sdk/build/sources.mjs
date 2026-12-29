import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { analyze } from "./analyze.mjs";

export const repository = path.resolve(import.meta.dirname, "../../..");

const roots = [
  { part: "app", prefix: "desktop", directory: "apps/desktop/src/renderer" },
  { part: "app", prefix: "ui", directory: "packages/ui/src" },
  { part: "app", prefix: "runtime", directory: "packages/client-runtime/src" },
  { part: "app", prefix: "avatars", directory: "packages/avatars/src" },
  { part: "daemon", prefix: "daemon", directory: "apps/daemon/src" },
];

export const recoveryCore = {
  "desktop:app/main": "Starts Chef, with or without plug-ins.",
  "desktop:shared/plugins/": "Loads plug-ins and contains their crashes.",
  "runtime:connection": "Runs in Electron main, which holds server connections and tokens.",
  "runtime:links": "Runs in Electron main, which holds server connections and tokens.",
  "runtime:pairing": "Runs in Electron main, which holds server connections and tokens.",
  "daemon:index": "Starts the daemon, with or without plug-ins.",
  "daemon:cli/": "Starts the daemon, with or without plug-ins.",
  "daemon:plugins/": "Loads plug-ins, contains their failures and keeps their data apart.",
  "daemon:server/serve": "Starts the daemon, with or without plug-ins.",
  "daemon:server/daemon-lock": "Keeps two daemons from sharing one data directory.",
  "daemon:server/unix-socket": "Opens the socket the recovery commands arrive on.",
  "daemon:server/remote-endpoint": "Decides which devices may connect.",
  "daemon:server/connections": "Decides who receives what the daemon sends.",
  "daemon:server/request": "Decodes commands and checks permissions.",
  "daemon:server/router": "Brings the recovery commands to their handlers.",
  "daemon:server/exchange": "Brings the recovery commands to their handlers.",
  "daemon:server/hello": "Answers clients before their permissions are known.",
  "daemon:server/error-response": "Names the plug-in that failed.",
  "daemon:server/report-error": "Names the plug-in that failed.",
  "daemon:server/handlers/plugins": "Turns plug-ins off.",
  "daemon:server/handlers/remote-access": "Decides which devices may connect.",
  "daemon:remote/": "Checks permissions and holds device tokens.",
  "daemon:shared/errors": "Runs the permission checks.",
  "daemon:shared/secrets": "Holds the key to saved secrets.",
  "daemon:engines/pi/credential-store": "Holds secrets.",
  "daemon:agents/credentials": "Holds secrets.",
  "daemon:shared/redaction": "Keeps secrets out of what Chef saves and shows.",
  "daemon:mcp/oauth-vault": "Holds secrets.",
};

const skipped = /(?:\.d\.ts|\.test\.tsx?|\.stories\.tsx?)$/;

export function moduleBase(file) {
  const relative = path.relative(repository, file).replaceAll(path.sep, "/");
  const root = roots.find(({ directory }) => relative.startsWith(`${directory}/`));

  if (!root || !/\.tsx?$/.test(relative) || skipped.test(relative)) return undefined;

  const base = `${root.prefix}:${relative.slice(root.directory.length + 1).replace(/\.tsx?$/, "")}`;

  return Object.keys(recoveryCore).some((entry) =>
    entry.endsWith("/") ? base.startsWith(entry) : base === entry,
  )
    ? undefined
    : base;
}

export const analyzeFile = (file, code) => {
  const base = moduleBase(file);

  return base === undefined ? undefined : analyze(code, base, { jsx: file.endsWith("x") });
};

export async function sources(part) {
  const found = await Promise.all(
    roots.filter((root) => root.part === part).map(async ({ directory }) => {
      const root = path.join(repository, directory);
      const entries = await readdir(root, { recursive: true });

      return entries.map((entry) => path.join(root, entry));
    }),
  );

  const analyses = await Promise.all(
    found
      .flat()
      .filter((file) => moduleBase(file) !== undefined)
      .toSorted()
      .map(async (file) => ({ file, ...analyzeFile(file, await readFile(file, "utf8")) })),
  );

  return analyses.map(({ file, seams, gaps }) => ({
    file: path.relative(repository, file).replaceAll(path.sep, "/"),
    seams,
    gaps,
  }));
}

export async function uiModules() {
  const manifest = await readFile(path.join(repository, "packages/ui/package.json"), "utf8");

  return Object.entries(JSON.parse(manifest).exports)
    .filter(([entry]) => !entry.endsWith(".css"))
    .map(([entry, file]) => ({
      name: `@usechef/ui${entry.slice(1)}`,
      source: `@chef/ui${entry.slice(1)}`,
      file: path.join(repository, "packages/ui", file),
    }));
}

export const addresses = async (part) =>
  Object.fromEntries(
    (await sources(part)).flatMap((file) =>
      file.seams.map(({ address, fingerprint }) => [address, fingerprint]),
    ),
  );
