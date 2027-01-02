import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { bundleNode } from "./bundle-node.mjs";
import { stageDaemonRuntime } from "./stage-runtime.mjs";

const targets = ["linux-x64", "linux-arm64", "darwin-arm64"];
const daemonDir = fileURLToPath(new URL("../", import.meta.url));
const outDir = path.join(daemonDir, "out");
const manifest = JSON.parse(await readFile(path.join(daemonDir, "package.json"), "utf8"));
const host = `${process.platform}-${process.arch}`;
const { values } = parseArgs({ options: { target: { type: "string", default: host } } });

if (!targets.includes(values.target))
  fail(`chef-daemon ships for ${targets.join(", ")}, not ${values.target}.`);

if (values.target !== host)
  fail(
    `This script packages the host's native modules, so it builds ${host} only. Build linux targets with \`bun run package:daemon:linux\` (Docker).`,
  );

const [major, minor] = process.versions.node.split(".").map(Number);

if (major < 22 || (major === 22 && minor < 19))
  fail(`The daemon needs Node 22.19 or later; this build runs Node ${process.version}.`);

const version = process.env.CHEF_DAEMON_BUILD_VERSION || buildVersion();
const name = `chef-daemon-${version}-${host}`;
const stagingDir = await mkdtemp(path.join(tmpdir(), "chef-daemon-package-"));

try {
  const root = path.join(stagingDir, name);
  await mkdir(root);

  await stageDaemonRuntime(root, {
    name: "chef-daemon",
    version,
    type: "module",
    chef: { target: host, node: process.version },
  });

  await mkdir(path.join(root, "bin"));
  await cp(path.join(daemonDir, "bin", "chef-daemon"), path.join(root, "bin", "chef-daemon"));
  await bundleNode(root);

  await mkdir(outDir, { recursive: true });
  execFileSync("chmod", ["-R", "u+rwX,go+rX,go-w", root]);
  const tarball = path.join(outDir, `${name}.tar.gz`);
  execFileSync("tar", ["-czf", tarball, "-C", stagingDir, name], {
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });

  const digest = createHash("sha256")
    .update(await readFile(tarball))
    .digest("hex");

  await writeFile(`${tarball}.sha256`, `${digest}  ${path.basename(tarball)}\n`);
  console.log(`Packaged the Chef daemon: ${tarball}`);
} finally {
  await rm(stagingDir, { recursive: true, force: true });
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function buildVersion() {
  const commit = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: daemonDir,
    encoding: "utf8",
  });

  return commit.status === 0 ? `${manifest.version}-${commit.stdout.trim()}` : manifest.version;
}
