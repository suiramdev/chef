import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs, promisify } from "node:util";

import { build } from "esbuild";
import { rollup } from "rollup";
import { dts } from "rollup-plugin-dts";

import { overridePoints } from "./override-points.mjs";
import { repository, uiModules } from "./sources.mjs";

const sdk = path.join(import.meta.dirname, "..");
const ui = path.join(repository, "packages/ui");
const importedName = "@chef/plugin-sdk";

const ownModules = ["app", "daemon"].map((name) => ({
  name: `${importedName}/${name}`,
  file: path.join(sdk, "src", `${name}.ts`),
  entry: name,
}));

async function bundleTypes(directory) {
  const uiEntries = (await uiModules()).map((module) => ({
    ...module,
    entry: module.name.replace("@chef/", ""),
  }));

  const bundle = await rollup({
    input: Object.fromEntries(
      [...ownModules, ...uiEntries].map(({ entry, file }) => [entry, file]),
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

const bundleCode = (directory) =>
  Promise.all([
    build({
      entryPoints: ownModules.map(({ file }) => file),
      outdir: path.join(directory, "dist"),
      format: "esm",
      target: "es2022",
    }),
    build({
      entryPoints: [path.join(sdk, "src/cli/index.ts")],
      outfile: path.join(directory, "bin/chef-plugin.js"),
      bundle: true,
      minifySyntax: true,
      format: "esm",
      platform: "node",
      target: "node22",
      external: ["esbuild"],
      banner: {
        js: '#!/usr/bin/env node\nimport{createRequire as $chefRequire}from"node:module";const require=$chefRequire(import.meta.url);',
      },
    }),
  ]);

async function manifest(name) {
  const own = JSON.parse(await readFile(path.join(sdk, "package.json"), "utf8"));

  return {
    name,
    version: own.version,
    private: true,
    description: "Build plug-ins for Chef",
    keywords: ["chef", "chef-plugin"],
    license: own.license,
    repository: {
      type: "git",
      url: "git+https://github.com/suiramdev/chef.git",
      directory: "packages/plugin-sdk",
    },
    type: "module",
    bin: { "chef-plugin": "bin/chef-plugin.js" },
    exports: {
      "./app": { types: "./dist/app.d.ts", default: "./dist/app.js" },
      "./daemon": { types: "./dist/daemon.d.ts", default: "./dist/daemon.js" },
      "./ui/*": { types: "./dist/ui/*.d.ts" },
      "./package.json": "./package.json",
    },
    engines: { node: ">=22.15" },
    dependencies: { esbuild: own.dependencies.esbuild },
    peerDependencies: { "@types/react": "^19.0.0" },
  };
}

export async function stagePluginSdk(directory, { chef, name = importedName } = {}) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
  await Promise.all([bundleTypes(path.join(directory, "dist")), bundleCode(directory)]);

  const guide = await readFile(path.join(repository, "docs/plugins.md"), "utf8");

  await writeFile(
    path.join(directory, "README.md"),
    guide.replace(/\]\((?!https?:|#)/g, "](https://github.com/suiramdev/chef/blob/main/docs/"),
  );

  await cp(path.join(repository, "LICENSE"), path.join(directory, "LICENSE"));
  await writeFile(
    path.join(directory, "package.json"),
    `${JSON.stringify(await manifest(name), null, 2)}\n`,
  );

  if (chef !== undefined)
    await writeFile(
      path.join(directory, "override-points.json"),
      JSON.stringify(await overridePoints(chef)),
    );
}

export async function packPluginSdk(directory, destination) {
  const packed = await mkdtemp(path.join(tmpdir(), "chef-plugin-sdk-"));

  try {
    const { stdout } = await promisify(execFile)(
      "npm",
      ["pack", "--json", "--ignore-scripts", "--pack-destination", packed],
      { cwd: directory, shell: process.platform === "win32" },
    );

    const [{ filename }] = JSON.parse(stdout);

    await rename(path.join(packed, filename), destination);
  } finally {
    await rm(packed, { recursive: true, force: true });
  }
}

export async function stagePluginSdkForAgents(directory, chef) {
  await stagePluginSdk(directory, { chef });
  await packPluginSdk(directory, path.join(directory, "chef-plugin-sdk.tgz"));
}

if (process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({
    options: { chef: { type: "string" }, name: { type: "string" } },
  });

  const directory = path.join(sdk, "out/package");

  await stagePluginSdk(directory, values);
  console.log(`Prepared ${values.name ?? importedName} in ${directory}`);
}
