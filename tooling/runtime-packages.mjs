import { cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

export async function copyRuntimePackage(
  modulesDir,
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

export async function copySqlite(modulesDir, requireFrom) {
  const sqlite = await copyRuntimePackage(modulesDir, requireFrom, "better-sqlite3", [
    "lib",
    "LICENSE",
  ]);

  const bindings = await copyRuntimePackage(modulesDir, sqlite.require, "bindings", [
    "bindings.js",
    "LICENSE.md",
  ]);

  await copyRuntimePackage(modulesDir, bindings.require, "file-uri-to-path", [
    "index.js",
    "LICENSE",
  ]);

  const nativeBinding = sqlite.require("bindings")({
    bindings: "better_sqlite3.node",
    module_root: sqlite.sourceDir,
  });

  const nativeDir = path.join(sqlite.destinationDir, "build", "Release");
  await mkdir(nativeDir, { recursive: true });
  await cp(nativeBinding.path, path.join(nativeDir, "better_sqlite3.node"), { dereference: true });
}
