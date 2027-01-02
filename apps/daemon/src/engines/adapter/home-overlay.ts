import { lstat, mkdir, readdir, rename, rm, stat, symlink } from "node:fs/promises";
import { join } from "node:path";

const isMissing = () => undefined;

async function returnReplaced(native: string, overlay: string, owned: ReadonlySet<string>) {
  for (const entry of await readdir(overlay, { withFileTypes: true })) {
    if (owned.has(entry.name)) continue;

    const path = join(overlay, entry.name);
    const original = join(native, entry.name);

    if (entry.isFile()) {
      const [replaced, kept] = await Promise.all([stat(path), stat(original).catch(isMissing)]);

      if (!kept || replaced.mtimeMs > kept.mtimeMs) await rename(path, original);
      else await rm(path);
    } else if (entry.isDirectory() && !(await lstat(original).catch(isMissing)))
      await rename(path, original);
  }
}

export async function overlayHome(
  native: string,
  overlay: string,
  owned: ReadonlySet<string>,
): Promise<void> {
  await Promise.all([
    mkdir(native, { recursive: true, mode: 0o700 }),
    mkdir(overlay, { recursive: true, mode: 0o700 }),
  ]);

  await returnReplaced(native, overlay, owned);

  for (const entry of await readdir(native, { withFileTypes: true })) {
    if (owned.has(entry.name)) continue;

    const link = join(overlay, entry.name);

    if (await lstat(link).catch(isMissing)) continue;

    await symlink(join(native, entry.name), link, entry.isDirectory() ? "junction" : "file").catch(
      async (cause: unknown) => {
        if (!(await lstat(link).catch(isMissing))) throw cause;
      },
    );
  }
}
