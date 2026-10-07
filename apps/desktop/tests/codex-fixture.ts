import { chmod, copyFile, mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Owned native-protocol state, never a real account or model connection. */
export async function installCodexFixture(directory: string) {
  const binDirectory = path.join(directory, "controlled-codex-bin");
  const home = path.join(directory, "home");
  const profile = path.join(directory, "codex");
  const temporaryDirectory = path.join(directory, "native-tmp");

  for (const destination of [
    binDirectory,
    home,
    path.join(home, ".codex"),
    profile,
    temporaryDirectory,
  ])
    await mkdir(destination, { recursive: true, mode: 0o700 });

  await writeFile(
    path.join(directory, ".chef-codex-fixture-owner"),
    "chef-controlled-codex-owned-root-v1\n",
  );

  await writeFile(
    path.join(profile, "selected-provider.json"),
    JSON.stringify({ provider: "disconnected" }),
  );

  await writeFile(
    path.join(home, ".codex", "selected-provider.json"),
    JSON.stringify({ provider: "disconnected" }),
  );

  const executable = path.join(binDirectory, "codex");
  await copyFile(
    fileURLToPath(new URL("../../daemon/tests/fixtures/controlled-codex.mjs", import.meta.url)),
    executable,
  );

  await chmod(executable, 0o700);
  await symlink(process.execPath, path.join(binDirectory, "node"));
  await symlink(
    fileURLToPath(new URL("../../../node_modules", import.meta.url)),
    path.join(directory, "node_modules"),
    "dir",
  );

  return { binDirectory, executable, home, profile, temporaryDirectory };
}
