import { chmodSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { buildForNode } from "../../../tooling/native-modules.mjs";

const daemonRequire = createRequire(path.join(import.meta.dirname, "..", "package.json"));

buildForNode(daemonRequire, ["better-sqlite3", "node-pty"]);

// SAFETY: node-pty publishes its macOS spawn-helper without the execute bit, so every terminal fails with "posix_spawnp failed".
if (process.platform === "darwin") {
  const directory = path.dirname(daemonRequire.resolve("node-pty/package.json"));
  const { dir } = daemonRequire("node-pty/lib/utils.js").loadNativeModule("pty");
  chmodSync(path.resolve(directory, "lib", dir, "spawn-helper"), 0o755);
}
