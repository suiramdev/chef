import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export async function bundleNode(root, probe) {
  const runtimeDir = path.join(root, "runtime");
  const release = `node-${process.version}-${process.platform}-${process.arch}`;
  const base = `https://nodejs.org/dist/${process.version}`;
  const archive = await download(`${base}/${release}.tar.gz`);
  const sums = (await download(`${base}/SHASUMS256.txt`)).toString("utf8");
  const expected = sums
    .split("\n")
    .find((line) => line.endsWith(`  ${release}.tar.gz`))
    ?.split(" ")[0];

  const actual = createHash("sha256").update(archive).digest("hex");

  if (!expected || expected !== actual)
    throw new Error(`${release}.tar.gz doesn't match SHASUMS256.txt.`);

  const extractDir = await mkdtemp(path.join(tmpdir(), "chef-node-"));

  try {
    const archivePath = path.join(extractDir, `${release}.tar.gz`);
    await writeFile(archivePath, archive);
    execFileSync("tar", ["-xzf", archivePath, "-C", extractDir]);
    await mkdir(path.join(runtimeDir, "bin"), { recursive: true });
    await cp(path.join(extractDir, release, "bin", "node"), path.join(runtimeDir, "bin", "node"));
    await cp(path.join(extractDir, release, "LICENSE"), path.join(runtimeDir, "LICENSE"));
  } finally {
    await rm(extractDir, { recursive: true, force: true });
  }

  const probed = spawnSync(path.join(runtimeDir, "bin", "node"), ["-e", probe], {
    cwd: root,
    encoding: "utf8",
  });

  if (probed.status !== 0)
    throw new Error(`The bundled Node can't load the native modules:\n${probed.stderr}`);

  return runtimeDir;
}

async function download(url) {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`Downloading ${url} failed with HTTP ${response.status}.`);

  return Buffer.from(await response.arrayBuffer());
}
