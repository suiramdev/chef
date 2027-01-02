import { chmod, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { stagePluginSdkForAgents } from "@usechef/plugin-sdk/package";

import { copyPackageClosure } from "./package-closure.mjs";

const daemonDir = fileURLToPath(new URL("../", import.meta.url));
const repositoryDir = path.resolve(daemonDir, "../..");
const daemonRequire = createRequire(path.join(daemonDir, "package.json"));

export const runtimeEntries = [
  "dist",
  "package.json",
  "node_modules",
  "marketplace",
  "plugin-sdk",
  "LICENSE",
];

export async function stageDaemonRuntime(resourcesDir, manifest = { type: "module" }) {
  const modulesDir = path.join(resourcesDir, "node_modules");
  await mkdir(modulesDir, { recursive: true });

  await cp(path.join(daemonDir, "dist"), path.join(resourcesDir, "dist"), {
    recursive: true,
    dereference: true,
  });

  await writeFile(path.join(resourcesDir, "package.json"), JSON.stringify(manifest));

  await cp(path.join(repositoryDir, "LICENSE"), path.join(resourcesDir, "LICENSE"));

  async function copyRuntimePackage(
    requireFrom,
    name,
    files,
    manifestPath = requireFrom.resolve(`${name}/package.json`),
  ) {
    const sourceDir = path.dirname(manifestPath);
    const destinationDir = path.join(modulesDir, name);
    await mkdir(destinationDir, { recursive: true });

    for (const file of ["package.json", ...files]) {
      await cp(path.join(sourceDir, file), path.join(destinationDir, file), {
        recursive: true,
        dereference: true,
      });
    }

    return { sourceDir, destinationDir, require: createRequire(manifestPath) };
  }

  const sqlite = await copyRuntimePackage(daemonRequire, "better-sqlite3", ["lib", "LICENSE"]);
  const bindings = await copyRuntimePackage(sqlite.require, "bindings", [
    "bindings.js",
    "LICENSE.md",
  ]);

  await copyRuntimePackage(bindings.require, "file-uri-to-path", ["index.js", "LICENSE"]);

  const nativeBinding = sqlite.require("bindings")({
    bindings: "better_sqlite3.node",
    module_root: sqlite.sourceDir,
  });

  const nativeDir = path.join(sqlite.destinationDir, "build", "Release");
  await mkdir(nativeDir, { recursive: true });
  await cp(nativeBinding.path, path.join(nativeDir, "better_sqlite3.node"), { dereference: true });

  // SAFETY: the keychain binding ships as one N-API package per platform; the daemon loads it lazily and falls back to its key file without it.
  const keyring = await copyRuntimePackage(daemonRequire, "@napi-rs/keyring", [
    "index.js",
    "LICENSE",
  ]);

  const keyringBindings = Object.keys(
    JSON.parse(await readFile(path.join(keyring.sourceDir, "package.json"), "utf8"))
      .optionalDependencies,
  ).filter((name) => name.startsWith(`@napi-rs/keyring-${process.platform}-${process.arch}`));

  for (const name of keyringBindings) {
    const manifestPath = (() => {
      try {
        return keyring.require.resolve(`${name}/package.json`);
      } catch {
        return null;
      }
    })();

    if (!manifestPath) continue;
    const sourceDir = path.dirname(manifestPath);
    await cp(sourceDir, path.join(modulesDir, name), { recursive: true, dereference: true });
  }

  const speech = path.dirname(daemonRequire.resolve("sherpa-onnx-node"));
  const speechBinding = `sherpa-onnx-${process.platform === "win32" ? "win" : process.platform}-${process.arch}`;

  for (const [name, directory] of [
    ["sherpa-onnx-node", speech],
    [
      speechBinding,
      path.dirname(createRequire(path.join(speech, "package.json")).resolve(speechBinding)),
    ],
  ])
    await cp(directory, path.join(modulesDir, name), { recursive: true, dereference: true });

  let piPackages = 0;

  // SAFETY: the daemon resolves the Anthropic auth extension at runtime, so it ships beside Pi rather than inside the bundle.
  for (const name of ["@earendil-works/pi-coding-agent", "@gotgenes/pi-anthropic-auth"])
    piPackages += await copyPackageClosure(daemonDir, name, modulesDir);

  console.log(`Bundled Pi with ${piPackages} packages.`);

  await cp(path.resolve(daemonDir, "../../marketplace"), path.join(resourcesDir, "marketplace"), {
    recursive: true,
  });

  const { version } = JSON.parse(await readFile(path.join(daemonDir, "package.json"), "utf8"));

  await stagePluginSdkForAgents(
    path.join(resourcesDir, "plugin-sdk"),
    process.env.CHEF_DAEMON_BUILD_VERSION || version,
  );

  const pty = await copyRuntimePackage(daemonRequire, "node-pty", ["lib", "LICENSE"]);
  const ptyLoader = pty.require("./lib/utils.js");
  const nativeNames =
    process.platform === "win32" ? ["pty", "conpty", "conpty_console_list"] : ["pty"];

  const nativeDirectories = new Set();

  for (const name of nativeNames) {
    const native = ptyLoader.loadNativeModule(name);
    nativeDirectories.add(path.resolve(pty.sourceDir, "lib", native.dir));
  }

  for (const directory of nativeDirectories) {
    const destination = path.join(pty.destinationDir, path.relative(pty.sourceDir, directory));
    await cp(directory, destination, {
      recursive: true,
      dereference: true,
      filter: (source) =>
        !["obj.target", ".deps"].includes(path.basename(source)) && !source.endsWith(".pdb"),
    });

    if (process.platform === "darwin") await chmod(path.join(destination, "spawn-helper"), 0o755);
  }

  return runtimeEntries.map((entry) => path.join(resourcesDir, entry));
}
