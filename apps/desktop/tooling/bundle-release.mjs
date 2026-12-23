import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const releasesDir = fileURLToPath(new URL("../../../releases/", import.meta.url));

export async function bundleRelease(version, resourcesDir) {
  if (version.startsWith("0.0.0")) return [];
  const destination = path.join(resourcesDir, "release");

  await mkdir(destination, { recursive: true });

  for (const file of ["notes.md", "thumbnail.png"])
    await cp(path.join(releasesDir, version, file), path.join(destination, file));

  return [destination];
}
