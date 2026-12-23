import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { bundleNode } from "./bundle-node.mjs";

const targets = ["linux-x64", "linux-arm64", "darwin-arm64"];
const host = `${process.platform}-${process.arch}`;

export async function packageProgram({ program, title, workspaceDir, version, stage, probe }) {
  const outDir = path.join(workspaceDir, "out");
  const { values } = parseArgs({ options: { target: { type: "string", default: host } } });

  if (!targets.includes(values.target))
    fail(`${program} ships for ${targets.join(", ")}, not ${values.target}.`);

  if (values.target !== host)
    fail(
      `This script packages the host's native modules, so it builds ${host} only. Build linux targets in Docker with the workspace's Dockerfile.`,
    );

  const release = version || (await buildVersion(workspaceDir));
  const name = `${program}-${release}-${host}`;
  const stagingDir = await mkdtemp(path.join(tmpdir(), `${program}-package-`));

  try {
    const root = path.join(stagingDir, name);
    await mkdir(root);

    await stage(root, {
      name: program,
      version: release,
      type: "module",
      chef: { target: host, node: process.version },
    });

    await mkdir(path.join(root, "bin"));
    await cp(path.join(workspaceDir, "bin", program), path.join(root, "bin", program));
    await bundleNode(root, probe);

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
    console.log(`Packaged ${title}: ${tarball}`);
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
}

export function fail(message) {
  console.error(message);
  process.exit(1);
}

async function buildVersion(workspaceDir) {
  const manifest = JSON.parse(await readFile(path.join(workspaceDir, "package.json"), "utf8"));
  const commit = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: workspaceDir,
    encoding: "utf8",
  });

  return commit.status === 0 ? `${manifest.version}-${commit.stdout.trim()}` : manifest.version;
}
