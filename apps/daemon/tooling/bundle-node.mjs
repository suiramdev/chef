import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export async function bundleNode(root) {
  const runtimeDir = path.join(root, "runtime");
  const windows = process.platform === "win32";
  const release = `node-${process.version}-${windows ? "win" : process.platform}-${process.arch}`;
  const archiveName = `${release}.${windows ? "zip" : "tar.gz"}`;
  const executable = windows ? "node.exe" : "node";
  const base = `https://nodejs.org/dist/${process.version}`;
  const archive = await download(`${base}/${archiveName}`);
  const sums = (await download(`${base}/SHASUMS256.txt`)).toString("utf8");
  const expected = sums
    .split("\n")
    .find((line) => line.endsWith(`  ${archiveName}`))
    ?.split(" ")[0];

  const actual = createHash("sha256").update(archive).digest("hex");

  if (!expected || expected !== actual)
    throw new Error(`${archiveName} doesn't match SHASUMS256.txt.`);

  const extractDir = await mkdtemp(path.join(tmpdir(), "chef-node-"));

  try {
    const archivePath = path.join(extractDir, archiveName);
    await writeFile(archivePath, archive);
    execFileSync(windows ? path.join(process.env.SystemRoot, "System32", "tar.exe") : "tar", [
      "-xf",
      archivePath,
      "-C",
      extractDir,
    ]);

    await mkdir(path.join(runtimeDir, "bin"), { recursive: true });
    await cp(
      path.join(extractDir, release, windows ? "" : "bin", executable),
      path.join(runtimeDir, "bin", executable),
    );

    await cp(path.join(extractDir, release, "LICENSE"), path.join(runtimeDir, "LICENSE"));
  } finally {
    await rm(extractDir, { recursive: true, force: true });
  }

  const probe = spawnSync(
    path.join(runtimeDir, "bin", executable),
    ["-e", 'new (require("better-sqlite3"))(":memory:").close(); require("node-pty")'],
    { cwd: root, encoding: "utf8" },
  );

  if (probe.status !== 0)
    throw new Error(`The bundled Node can't load the native modules:\n${probe.stderr}`);

  return runtimeDir;
}

async function download(url) {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`Downloading ${url} failed with HTTP ${response.status}.`);

  return Buffer.from(await response.arrayBuffer());
}
