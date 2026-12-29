import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs, promisify } from "node:util";

import { build } from "esbuild";

import { overridePoints } from "./override-points.mjs";
import { packagedModules, sdkName } from "./modules.mjs";
import { repository } from "./sources.mjs";

const sdk = path.join(import.meta.dirname, "..");

const typesHeapMegabytes = 4096;

const bundleTypes = (directory) =>
  promisify(execFile)("node", [
    `--max-old-space-size=${typesHeapMegabytes}`,
    path.join(import.meta.dirname, "types.mjs"),
    directory,
  ]);

const bundleCode = (directory) =>
  Promise.all([
    build({
      entryPoints: packagedModules.map(({ file }) => file),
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

async function manifest() {
  const own = JSON.parse(await readFile(path.join(sdk, "package.json"), "utf8"));

  return {
    name: sdkName,
    version: own.version,
    description: "Build plug-ins for Chef",
    keywords: ["chef", "chef-plugin"],
    license: own.license,
    repository: {
      type: "git",
      url: "git+https://github.com/suiramdev/chef.git",
      directory: "packages/plugin-sdk",
    },
    publishConfig: { access: "public" },
    type: "module",
    bin: { "chef-plugin": "bin/chef-plugin.js" },
    exports: {
      "./app": { types: "./dist/app.d.ts", default: "./dist/app.js" },
      "./daemon": { types: "./dist/daemon.d.ts", default: "./dist/daemon.js" },
      "./pi": { types: "./dist/pi.d.ts", default: "./dist/pi.js" },
      "./ui/*": { types: "./dist/ui/*.d.ts" },
      "./package.json": "./package.json",
    },
    engines: { node: ">=22.15" },
    dependencies: { esbuild: own.dependencies.esbuild },
    peerDependencies: { "@types/react": "^19.0.0" },
  };
}

export async function stagePluginSdk(directory, { chef } = {}) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
  await Promise.all([bundleTypes(path.join(directory, "dist")), bundleCode(directory)]);

  const guide = await readFile(path.join(repository, "docs/plugins.md"), "utf8");

  await writeFile(
    path.join(directory, "README.md"),
    guide.replace(/\]\((?!https?:|#)/g, "](https://github.com/suiramdev/chef/blob/main/docs/"),
  );

  for (const file of ["LICENSE", "PLUGIN-EXCEPTION.md"])
    await cp(path.join(repository, file), path.join(directory, file));

  await cp(path.join(sdk, "examples"), path.join(directory, "examples"), { recursive: true });
  await writeFile(
    path.join(directory, "package.json"),
    `${JSON.stringify(await manifest(), null, 2)}\n`,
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
    options: { chef: { type: "string" } },
  });

  const directory = path.join(sdk, "out/package");

  await stagePluginSdk(directory, values);
  console.log(`Prepared ${sdkName} in ${directory}`);
}
