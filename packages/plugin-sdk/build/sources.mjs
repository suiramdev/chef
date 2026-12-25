import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { analyze } from "./analyze.mjs";

export const repository = path.resolve(import.meta.dirname, "../../..");

const roots = [
  { prefix: "desktop", directory: "apps/desktop/src/renderer" },
  { prefix: "ui", directory: "packages/ui/src" },
  { prefix: "runtime", directory: "packages/client-runtime/src" },
  { prefix: "avatars", directory: "packages/avatars/src" },
];

export const recoveryCore = {
  "desktop:app/main": "Starts Chef, with or without plug-ins.",
  "desktop:shared/plugins/": "Loads plug-ins and contains their crashes.",
  "runtime:connection": "Runs in Electron main, which holds server connections and tokens.",
  "runtime:links": "Runs in Electron main, which holds server connections and tokens.",
  "runtime:pairing": "Runs in Electron main, which holds server connections and tokens.",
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

export async function sources() {
  const found = await Promise.all(
    roots.map(async ({ directory }) => {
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
