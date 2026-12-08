import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { release, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { packager } from "@electron/packager";

import { copyPackageClosure } from "./package-closure.mjs";

const desktopDir = fileURLToPath(new URL("../", import.meta.url));
const daemonDir = path.resolve(desktopDir, "../daemon");
const extensionsDir = path.resolve(desktopDir, "../../extensions");
const desktopRequire = createRequire(path.join(desktopDir, "package.json"));
const daemonRequire = createRequire(path.join(daemonDir, "package.json"));
const uiDir = path.resolve(desktopDir, "../../packages/ui");
const uiRequire = createRequire(path.join(uiDir, "package.json"));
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

  const licensesDir = path.join(appDir, "licenses");
  await mkdir(licensesDir);
  await cp(
    fileURLToPath(new URL("../LICENSE.md", import.meta.resolve("@pierre/diffs"))),
    path.join(licensesDir, "pierre-diffs.txt"),
  );

  const themeDir = fileURLToPath(new URL("../", import.meta.resolve("@pierre/theme")));
  await cp(path.join(themeDir, "LICENSE"), path.join(licensesDir, "pierre-theme.txt"));
  await cp(path.join(themeDir, "NOTICE.md"), path.join(licensesDir, "pierre-theme-notice.txt"));
  await cp(
    fileURLToPath(new URL("../LICENSE.md", import.meta.resolve("@pierre/theming"))),
    path.join(licensesDir, "pierre-theming.txt"),
  );

  const streamdownEntry = fileURLToPath(import.meta.resolve("streamdown"));

  const remendDir = createRequire(streamdownEntry)
    .resolve.paths("remend")
    ?.map((modules) => path.join(modules, "remend"))
    .find((directory) => existsSync(path.join(directory, "LICENSE")));

  if (!remendDir) throw new Error("Streamdown's remend dependency is not installed.");

  for (const [name, source] of [
    ["streamdown", path.resolve(path.dirname(streamdownEntry), "../LICENSE")],
    [
      "streamdown-code",
      fileURLToPath(new URL("../LICENSE", import.meta.resolve("@streamdown/code"))),
    ],
    ["remend", path.join(remendDir, "LICENSE")],
    ...["math", "mermaid"].map((plugin) => [
      `streamdown-${plugin}`,
      fileURLToPath(new URL("../LICENSE", import.meta.resolve(`@streamdown/${plugin}`))),
    ]),
  ]) {
    await cp(source, path.join(licensesDir, `${name}.txt`));
  }

  await cp(path.join(uiDir, "AGENTUI-NOTICE"), path.join(licensesDir, "agentui.txt"));
  const motionRequire = createRequire(uiRequire.resolve("motion/package.json"));
  const framerRequire = createRequire(motionRequire.resolve("framer-motion/package.json"));

  for (const [name, source] of [
    ["motion", path.join(path.dirname(uiRequire.resolve("motion/package.json")), "LICENSE.md")],
    [
      "framer-motion",
      path.join(path.dirname(motionRequire.resolve("framer-motion/package.json")), "LICENSE.md"),
    ],
    [
      "motion-dom",
      path.resolve(path.dirname(framerRequire.resolve("motion-dom")), "../../LICENSE.md"),
    ],
    [
      "motion-utils",
      path.resolve(path.dirname(framerRequire.resolve("motion-utils")), "../../LICENSE.md"),
    ],
    [
      "lucide-react",
      path.join(path.dirname(uiRequire.resolve("lucide-react/package.json")), "LICENSE"),
    ],
    ["tslib", path.join(path.dirname(motionRequire.resolve("tslib/package.json")), "LICENSE.txt")],
    [
      "tslib-copyright",
      path.join(path.dirname(motionRequire.resolve("tslib/package.json")), "CopyrightNotice.txt"),
    ],
  ]) {
    await cp(source, path.join(licensesDir, `${name}.txt`));
  }

  await writeFile(
    path.join(appDir, "package.json"),
    JSON.stringify({
      name: "chef",
      desktopName: "chef.desktop",
      version: desktopManifest.version,
      main: "dist/main/index.js",
    }),
  );

  await cp(path.join(daemonDir, "dist"), path.join(resourcesDir, "dist"), {
    recursive: true,
    dereference: true,
  });

  await writeFile(path.join(resourcesDir, "package.json"), JSON.stringify({ type: "module" }));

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

  let piPackages = 0;

  // SAFETY: the daemon resolves the Anthropic auth extension at runtime, so it ships beside Pi rather than inside the bundle.
  for (const name of ["@earendil-works/pi-coding-agent", "@gotgenes/pi-anthropic-auth"])
    piPackages += await copyPackageClosure(daemonDir, name, modulesDir);

  console.log(`Bundled Pi with ${piPackages} packages.`);

  const builtinsDir = path.join(resourcesDir, "extensions");
  const bundledClaudeCode = /^@anthropic-ai\/claude-agent-sdk-/;
  const unbundled = new Set(["@anthropic-ai/sdk", "@modelcontextprotocol/sdk"]);

  for (const entry of await readdir(extensionsDir, { withFileTypes: true })) {
    const sourceDir = path.join(extensionsDir, entry.name);
    const manifestPath = path.join(sourceDir, "package.json");

    if (!entry.isDirectory() || !existsSync(manifestPath)) continue;

    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

    if (!manifest.pi) continue;

    const destinationDir = path.join(builtinsDir, entry.name);

    await mkdir(destinationDir, { recursive: true });

    for (const file of ["package.json", "LICENSE", ...(manifest.files ?? ["src"])])
      if (existsSync(path.join(sourceDir, file)))
        await cp(path.join(sourceDir, file), path.join(destinationDir, file), {
          recursive: true,
          dereference: true,
        });

    let dependencies = 0;

    for (const name of Object.keys(manifest.dependencies ?? {}))
      dependencies += await copyPackageClosure(
        sourceDir,
        name,
        path.join(destinationDir, "node_modules"),
        (dependency) => unbundled.has(dependency) || bundledClaudeCode.test(dependency),
      );

    console.log(`Bundled the ${entry.name} extension with ${dependencies} packages.`);
  }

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
      filter: (source) => !["obj.target", ".deps"].includes(path.basename(source)),
    });

    if (process.platform === "darwin") await chmod(path.join(destination, "spawn-helper"), 0o755);
  }

  const outputPaths = await packager({
    dir: appDir,
    name: "Chef",
    appVersion: desktopManifest.version,
    electronVersion,
    icon:
      process.platform === "darwin"
        ? [
            path.join(desktopDir, "assets", "chef.icns"),
            ...((await hasActool())
              ? [path.join(desktopDir, "assets", "composer", "Chef.icon")]
              : []),
          ]
        : path.join(desktopDir, "assets", process.platform === "win32" ? "chef.ico" : "chef.png"),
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
      builtinsDir,
    ],
  });

  for (const outputPath of outputPaths) console.log(`Packaged Chef: ${outputPath}`);
} finally {
  await rm(stagingDir, { recursive: true, force: true });
}

async function hasActool() {
  if (Number(release().split(".")[0]) < 25) return false;

  try {
    await promisify(execFile)("actool", ["--version"]);

    return true;
  } catch {
    console.warn("actool not found (install Xcode 26); packaging Chef with chef.icns only.");

    return false;
  }
}
