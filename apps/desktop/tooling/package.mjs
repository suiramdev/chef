import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { release, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { bundleNode } from "@chef/daemon/tooling/bundle-node";
import { stageDaemonRuntime } from "@chef/daemon/tooling/stage-runtime";
import { packager } from "@electron/packager";

import { bundleRelease } from "./bundle-release.mjs";
import { buildCapsLight } from "./caps-light.mjs";

const desktopDir = fileURLToPath(new URL("../", import.meta.url));
const desktopRequire = createRequire(path.join(desktopDir, "package.json"));
const uiDir = path.resolve(desktopDir, "../../packages/ui");
const uiRequire = createRequire(path.join(uiDir, "package.json"));
const desktopManifest = JSON.parse(await readFile(path.join(desktopDir, "package.json"), "utf8"));
const electronVersion = desktopRequire("electron/package.json").version;
const stagingDir = await mkdtemp(path.join(tmpdir(), "chef-package-"));

try {
  const appDir = path.join(stagingDir, "app");
  const resourcesDir = path.join(stagingDir, "resources");
  await mkdir(appDir);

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

  const monacoDir = fileURLToPath(new URL("../../", import.meta.resolve("monaco-editor")));
  await cp(path.join(monacoDir, "LICENSE"), path.join(licensesDir, "monaco-editor.txt"));
  await cp(
    path.join(monacoDir, "ThirdPartyNotices.txt"),
    path.join(licensesDir, "monaco-editor-notices.txt"),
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
    [
      "pixilui-icons",
      path.join(path.dirname(uiRequire.resolve("@pixilui/icons/package.json")), "LICENSE"),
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

  if (process.platform === "darwin")
    await cp(
      path.join(desktopDir, "native", "PI-CAPS-BLINK-LICENSE"),
      path.join(licensesDir, "pi-caps-blink.txt"),
    );

  const daemonResources = await stageDaemonRuntime(resourcesDir);

  if (process.env.CHEF_BUNDLE_NODE === "1") daemonResources.push(await bundleNode(resourcesDir));

  const releaseResources = await bundleRelease(desktopManifest.version, resourcesDir);

  const capsLightResources = await buildCapsLight(resourcesDir);

  const outputPaths = await packager({
    dir: appDir,
    name: "Chef",
    appVersion: desktopManifest.version,
    electronVersion,
    win32metadata: { CompanyName: "Chef" },
    extendInfo: {
      NSMicrophoneUsageDescription:
        "Chef listens while you dictate a message or talk with an agent.",
    },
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
    extraResource: [...daemonResources, ...releaseResources, ...capsLightResources],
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
