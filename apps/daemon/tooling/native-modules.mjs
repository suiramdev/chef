import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const daemonRequire = createRequire(path.join(import.meta.dirname, "..", "package.json"));
const bin = path.resolve(import.meta.dirname, "../../../node_modules/.bin");

const openBindingProbes = {
  "better-sqlite3": (module) => `new (require(${module}))(":memory:").close()`,
  "node-pty": (module) => `require(${module})`,
};

const loadInChildProcess = (name, directory) =>
  spawnSync(process.execPath, ["-e", openBindingProbes[name](JSON.stringify(directory))], {
    encoding: "utf8",
  });

for (const name of Object.keys(openBindingProbes)) {
  const directory = path.dirname(daemonRequire.resolve(`${name}/package.json`));
  const before = loadInChildProcess(name, directory);

  if (before.status === 0) continue;
  if (!before.stderr.includes("NODE_MODULE_VERSION")) {
    process.stderr.write(before.stderr);
    process.exit(1);
  }

  const { install } = JSON.parse(
    readFileSync(path.join(directory, "package.json"), "utf8"),
  ).scripts;

  console.log(`Rebuilding ${name} for Node ${process.version}`);
  const rebuild = spawnSync(install, {
    cwd: directory,
    shell: true,
    stdio: "inherit",
    env: { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter) },
  });

  const after = loadInChildProcess(name, directory);

  if (rebuild.status !== 0 || after.status !== 0) {
    process.stderr.write(after.stderr);
    process.exit(1);
  }
}

// SAFETY: node-pty publishes its macOS spawn-helper without the execute bit, so every terminal fails with "posix_spawnp failed".
if (process.platform === "darwin") {
  const directory = path.dirname(daemonRequire.resolve("node-pty/package.json"));
  const { dir } = daemonRequire("node-pty/lib/utils.js").loadNativeModule("pty");
  chmodSync(path.resolve(directory, "lib", dir, "spawn-helper"), 0o755);
}
