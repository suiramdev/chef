import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { rollup } from "rollup";
import { dts } from "rollup-plugin-dts";

import { importedName, packagedModules } from "./modules.mjs";
import { repository, uiModules } from "./sources.mjs";

const ui = path.join(repository, "packages/ui");

async function bundleTypes(directory) {
  const uiEntries = (await uiModules()).map((module) => ({
    ...module,
    entry: module.name.replace("@chef/", ""),
  }));

  const bundle = await rollup({
    input: Object.fromEntries(
      [...packagedModules, ...uiEntries].map(({ entry, file }) => [entry, file]),
    ),
    external: [/^react(?:$|\/)/, /^react-dom(?:$|\/)/, "csstype"],
    plugins: [
      dts({
        respectExternal: true,
        tsconfig: path.join(ui, "tsconfig.json"),
        compilerOptions: { noEmit: false, types: ["vite/client", "node"] },
      }),
    ],
    onwarn(warning) {
      if (["UNRESOLVED_IMPORT", "MISSING_EXPORT"].includes(warning.code))
        throw new Error(`The SDK's types aren't complete. ${warning.message}`);
    },
  });

  const { output } = await bundle.write({
    dir: directory,
    format: "es",
    entryFileNames: "[name].d.ts",
    chunkFileNames: "shared/[name]-[hash].d.ts",
  });

  await bundle.close();

  const missing = new Set(
    output
      .flatMap((file) => [...(file.imports ?? []), ...(file.dynamicImports ?? [])])
      .filter((name) => !name.endsWith(".d.ts") && !/^(?:react|react-dom|csstype)(?:$|\/)/.test(name)),
  );

  if (missing.size > 0)
    throw new Error(`The SDK's types import ${[...missing].join(", ")}, which authors don't have.`);

  await writeFile(
    path.join(directory, "ui.d.ts"),
    uiEntries
      .map(
        ({ name, entry }) =>
          `declare module "${name}" {\n  export * from "${importedName}/${entry}";\n}\n`,
      )
      .join("\n"),
  );

  const app = path.join(directory, "app.d.ts");

  await writeFile(app, `/// <reference path="./ui.d.ts" />\n${await readFile(app, "utf8")}`);
}

const [directory] = process.argv.slice(2);

await bundleTypes(directory);
