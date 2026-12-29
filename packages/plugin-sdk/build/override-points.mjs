import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { operationNames } from "../src/targets.ts";
import { moduleBase, repository, sources, uiModules } from "./sources.mjs";

const alwaysProvided = [
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "@usechef/plugin-sdk/app",
];

export async function overridePoints(chef) {
  const sdk = JSON.parse(await readFile(path.join(import.meta.dirname, "../package.json"), "utf8"));
  const [app, daemon] = await Promise.all([sources("app"), sources("daemon")]);

  const addresses = (files) =>
    Object.fromEntries(
      files.flatMap(({ seams }) => seams.map(({ address, fingerprint }) => [address, fingerprint])),
    );

  return {
    schemaVersion: 1,
    chef,
    sdk: sdk.version,
    operations: operationNames,
    modules: [...alwaysProvided, ...(await uiModules()).map(({ name }) => name)],
    app: addresses(app),
    daemon: addresses(daemon),
    files: Object.fromEntries(
      [...app, ...daemon]
        .filter(({ seams }) => seams.length > 0)
        .map(({ file }) => [moduleBase(path.join(repository, file)), file]),
    ),
  };
}

if (process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({
    options: { chef: { type: "string" }, out: { type: "string" } },
  });

  if (!values.chef || !values.out) {
    console.error("Usage: node build/override-points.mjs --chef <version> --out <file>");
    process.exit(1);
  }

  const points = await overridePoints(values.chef);

  await writeFile(values.out, JSON.stringify(points));
  console.log(
    `Chef ${points.chef} has ${Object.keys(points.app).length} override points in the interface and ${Object.keys(points.daemon).length} in the daemon`,
  );
}
