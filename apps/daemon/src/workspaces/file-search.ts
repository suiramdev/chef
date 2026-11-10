import type { WorkspaceEntry } from "@chef/domain";

import { execute } from "../forge/cli-tools";
import { withoutGitEnvironment } from "../shared/processes";

const fileCacheMilliseconds = 5000;
const maxListingBytes = 64 * 1024 * 1024;
const maxPathLength = 1024;

interface WorkspaceFile {
  path: string;
  kind: WorkspaceEntry["kind"];
  lowerPath: string;
  lowerName: string;
}

const listings = new Map<string, { expires: number; files: Promise<WorkspaceFile[]> }>();

async function listFiles(root: string): Promise<WorkspaceFile[]> {
  const { stdout } = await execute(
    "git",
    [
      "--literal-pathspecs",
      "-C",
      root,
      "-c",
      "core.fsmonitor=false",
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "--deduplicate",
      "-z",
    ],
    {
      encoding: "buffer",
      timeout: 5000,
      maxBuffer: maxListingBytes,
      killSignal: "SIGKILL",
      env: {
        ...withoutGitEnvironment(process.env),
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
      },
    },
  );

  const entries: WorkspaceFile[] = [];
  const folders = new Set<string>();
  const entry = (path: string, kind: WorkspaceEntry["kind"]) => {
    const lowerPath = path.toLowerCase();
    const lowerName = lowerPath.slice(lowerPath.lastIndexOf("/") + 1);

    entries.push({
      path,
      kind,
      lowerPath: kind === "folder" ? `${lowerPath}/` : lowerPath,
      lowerName,
    });
  };

  for (const path of stdout.toString("utf8").split("\0")) {
    if (path.length === 0 || path.length > maxPathLength) continue;
    entry(path, "file");

    for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
      const folder = path.slice(0, end);

      if (folders.has(folder)) break;
      folders.add(folder);
      entry(folder, "folder");
    }
  }

  return entries;
}

function cachedFiles(root: string): Promise<WorkspaceFile[]> {
  const now = Date.now();
  const cached = listings.get(root);

  if (cached && cached.expires > now) return cached.files;

  for (const [key, entry] of listings) if (entry.expires <= now) listings.delete(key);

  const files = listFiles(root);
  const entry = { expires: now + fileCacheMilliseconds, files };
  listings.set(root, entry);
  files.catch(() => {
    if (listings.get(root) === entry) listings.delete(root);
  });

  return files;
}

function isSubsequence(query: string, text: string): boolean {
  let index = 0;

  for (const character of text) {
    if (character === query[index]) index += 1;
    if (index === query.length) return true;
  }

  return false;
}

function rank(file: WorkspaceFile, query: string): number | null {
  if (file.lowerName === query) return 0;
  if (file.lowerName.startsWith(query)) return 1;
  if (file.lowerName.includes(query)) return 2;
  if (file.lowerPath.includes(query)) return 3;
  if (isSubsequence(query, file.lowerPath)) return 4;

  return null;
}

export async function listWorkspaceFiles(
  roots: ReadonlyArray<{ repositoryId: string; path: string }>,
  query: string,
  limit = 50,
): Promise<WorkspaceEntry[]> {
  const needle = query.trim().toLowerCase();

  if (needle.length === 0 || roots.length === 0) return [];

  const listed = await Promise.allSettled(roots.map((root) => cachedFiles(root.path)));
  const failure = listed.find((result) => result.status === "rejected");

  if (failure && listed.every((result) => result.status === "rejected")) throw failure.reason;

  const matches: Array<WorkspaceEntry & { rank: number }> = [];

  listed.forEach((result, index) => {
    if (result.status === "rejected") return;
    const repositoryId = roots[index]!.repositoryId;

    for (const file of result.value) {
      const score = rank(file, needle);

      if (score !== null)
        matches.push({ repositoryId, path: file.path, kind: file.kind, rank: score });
    }
  });

  return matches
    .sort(
      (left, right) =>
        left.rank - right.rank ||
        left.path.length - right.path.length ||
        (left.path < right.path ? -1 : left.path > right.path ? 1 : 0),
    )
    .slice(0, limit)
    .map(({ rank: _rank, ...entry }) => entry);
}
