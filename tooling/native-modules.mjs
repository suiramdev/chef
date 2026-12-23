import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const bin = path.resolve(import.meta.dirname, "../node_modules/.bin");

const openBindingProbes = {
  "better-sqlite3": (module) => `new (require(${module}))(":memory:").close()`,
  "node-pty": (module) => `require(${module})`,
};

const loadInChildProcess = (name, directory) =>
  spawnSync(process.execPath, ["-e", openBindingProbes[name](JSON.stringify(directory))], {
    encoding: "utf8",
  });

export function buildForNode(requireFrom, names) {
  for (const name of names) {
    const directory = path.dirname(requireFrom.resolve(`${name}/package.json`));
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
}
