import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

interface Transcript {
  readonly root: string;
  readonly path: string;
  readonly modified: number;
}

async function transcriptIn(root: string, sessionId: string): Promise<Transcript | undefined> {
  const entries = await readdir(root, { recursive: true }).catch(() => []);
  const name = entries.find((entry) => entry.endsWith(`${sessionId}.jsonl`));

  if (name === undefined) return undefined;

  const path = join(root, name);

  return { root, path, modified: (await stat(path)).mtimeMs };
}

export async function carryTranscript(
  sessionId: string,
  sources: readonly string[],
  target: string,
): Promise<void> {
  const found = (
    await Promise.all(
      [...new Set([target, ...sources])].map((root) => transcriptIn(root, sessionId)),
    )
  ).filter((transcript) => transcript !== undefined);

  const [newest] = found.toSorted((left, right) => right.modified - left.modified);

  if (!newest || newest.root === target) return;

  const destination = join(target, relative(newest.root, newest.path));

  await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
  await copyFile(newest.path, destination);
}
