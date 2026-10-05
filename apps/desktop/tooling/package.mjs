import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import packager from "@electron/packager";

const desktopDir = fileURLToPath(new URL("../", import.meta.url));
const daemonDir = path.resolve(desktopDir, "../daemon");
const desktopRequire = createRequire(path.join(desktopDir, "package.json"));
const daemonRequire = createRequire(path.join(daemonDir, "package.json"));
const desktopManifest = JSON.parse(await readFile(path.join(desktopDir, "package.json"), "utf8"));
const electronVersion = desktopRequire("electron/package.json").version;
const stagingDir = await mkdtemp(path.join(tmpdir(), "chef-package-"));

try {
  const appDir = path.join(stagingDir, "app");
  const resourcesDir = path.join(stagingDir, "resources");
  const modulesDir = path.join(resourcesDir, "node_modules");
  await mkdir(appDir);
  await mkdir(modulesDir, { recursive: true });

  await cp(path.join(desktopDir, "dist"), path.join(appDir, "dist"), {
    recursive: true,
    dereference: true,
  });

  await writeFile(
    path.join(appDir, "package.json"),
    JSON.stringify({ name: "chef", version: desktopManifest.version, main: "dist/main/index.js" }),
  );

  await cp(path.join(daemonDir, "dist"), path.join(resourcesDir, "dist"), {
    recursive: true,
    dereference: true,
  });

  await writeFile(path.join(resourcesDir, "package.json"), JSON.stringify({ type: "module" }));

  // Copy the installed runtime closure, not workspace links or install-time tools.
  // better-sqlite3 uses bindings -> file-uri-to-path; prebuild-install is install-only.
  async function copyRuntimePackage(requireFrom, name, files) {
    const manifestPath = requireFrom.resolve(`${name}/package.json`);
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

  // Loading with system Node verifies the native ABI before packaging. Never rebuild
  // this daemon dependency for Electron; normalize the installed binding's location.
  const nativeBinding = sqlite.require("bindings")({
    bindings: "better_sqlite3.node",
    module_root: sqlite.sourceDir,
  });

  const nativeDir = path.join(sqlite.destinationDir, "build", "Release");
  await mkdir(nativeDir, { recursive: true });
  await cp(nativeBinding.path, path.join(nativeDir, "better_sqlite3.node"), { dereference: true });

  // node-pty's platform loader also resolves the adjacent spawn helper / ConPTY
  // resources. Preserve that directory outside ASAR and load its addon with Node,
  // not Electron, before copying it.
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
    await cp(directory, path.join(pty.destinationDir, path.relative(pty.sourceDir, directory)), {
      recursive: true,
      dereference: true,
      filter: (source) => !["obj.target", ".deps"].includes(path.basename(source)),
    });
  }

  const outputPaths = await packager({
    dir: appDir,
    name: "Chef",
    appVersion: desktopManifest.version,
    electronVersion,
    platform: process.platform,
    arch: process.arch,
    asar: true,
    prune: false,
    out: path.join(desktopDir, "out"),
    overwrite: true,
    tmpdir: path.join(stagingDir, "electron"),
    extraResource: [
      path.join(resourcesDir, "dist"),
      path.join(resourcesDir, "package.json"),
      modulesDir,
    ],
  });

  for (const outputPath of outputPaths) console.log(`Packaged Chef: ${outputPath}`);
} finally {
  await rm(stagingDir, { recursive: true, force: true });
}
