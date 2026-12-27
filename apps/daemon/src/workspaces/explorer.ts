import { createHash } from "node:crypto";
import { constants, type Dirent, type Stats } from "node:fs";
import { open, readdir, realpath, stat, writeFile, type FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

import type { WorkspaceDirectoryEntry, WorkspaceFile, WorkspaceFileSave } from "@chef/domain";

import { RepositoryError } from "../projects/repositories";
import { hasErrorCode } from "../shared/errors";
import { fileMedia } from "../shared/media-types";
import { maxFileBytes } from "./git";
import { textContent } from "./working-files";

const maxMediaBytes = 25 * 1024 * 1024;

const hiddenNames = new Set([".git", ".DS_Store"]);

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

type Location = { filename: string; info: Stats };

async function resolvePath(workspacePath: string, path: string): Promise<Location> {
  const root = await realpath(workspacePath);
  const filename = await realpath(join(root, path));
  const location = relative(root, filename);

  if (location === ".." || location.startsWith(`..${sep}`) || isAbsolute(location))
    throw new RepositoryError("This path leads outside the workspace, so Chef won't open it.");

  if (location.split(sep).includes(".git"))
    throw new RepositoryError("Chef doesn't open Git's own files.");

  return { filename, info: await stat(filename) };
}

const locate = (workspacePath: string, path: string): Promise<Location> =>
  resolvePath(workspacePath, path).catch(fail);

function fail(cause: unknown): never {
  if (hasErrorCode(cause, "ENOENT") || hasErrorCode(cause, "ENOTDIR"))
    throw new RepositoryError("This path no longer exists in the workspace.");

  if (hasErrorCode(cause, "EACCES") || hasErrorCode(cause, "EPERM"))
    throw new RepositoryError("Chef doesn't have permission to access this path.");

  if (hasErrorCode(cause, "ELOOP"))
    throw new RepositoryError("This symbolic link points back to itself.");

  throw cause;
}

async function entryKind(
  workspacePath: string,
  directory: string,
  entry: Dirent,
): Promise<WorkspaceDirectoryEntry["kind"] | null> {
  if (entry.isDirectory()) return "folder";
  if (entry.isFile()) return "file";
  if (!entry.isSymbolicLink()) return null;

  return locate(workspacePath, join(directory, entry.name)).then(
    ({ info }) => (info.isDirectory() ? "folder" : "file"),
    () => "file",
  );
}

export async function listWorkspaceDirectory(
  workspacePath: string,
  path: string,
): Promise<WorkspaceDirectoryEntry[]> {
  const { filename, info } = await locate(workspacePath, path);

  if (!info.isDirectory()) throw new RepositoryError("This path is not a folder.");

  const found = await readdir(filename, { withFileTypes: true }).catch(fail);

  const entries = await Promise.all(
    found
      .filter((entry) => !hiddenNames.has(entry.name))
      .map(async (entry) => ({
        name: entry.name,
        kind: await entryKind(workspacePath, path, entry),
      })),
  );

  return entries
    .flatMap(({ name, kind }) => (kind === null ? [] : [{ name, kind }]))
    .sort((left, right) =>
      left.kind === right.kind
        ? byName.compare(left.name, right.name)
        : left.kind === "folder"
          ? -1
          : 1,
    );
}

async function readBytes(handle: FileHandle, limit: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let length = 0;

  for await (const chunk of handle.createReadStream({ start: 0, end: limit, autoClose: false })) {
    const bytes = Buffer.from(chunk);

    chunks.push(bytes);
    length += bytes.length;
  }

  return length > limit ? null : Buffer.concat(chunks, length);
}

async function withFile<A>(
  filename: string,
  access: number,
  use: (handle: FileHandle) => Promise<A>,
): Promise<A> {
  const handle = await open(filename, access | constants.O_NOFOLLOW).catch(fail);

  try {
    return await use(handle);
  } finally {
    await handle.close();
  }
}

const contentVersion = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

export async function readWorkspaceFile(
  workspacePath: string,
  path: string,
): Promise<WorkspaceFile> {
  const { filename, info } = await locate(workspacePath, path);

  if (!info.isFile()) throw new RepositoryError("This path is not a file.");

  const media = fileMedia(path);
  const limit = media ? maxMediaBytes : maxFileBytes;
  const bytes =
    info.size > limit
      ? null
      : await withFile(filename, constants.O_RDONLY, (handle) => readBytes(handle, limit));

  if (bytes === null) return { path, size: info.size, content: { kind: "too-large" } };

  const size = bytes.length;

  if (media) return { path, size, content: { ...media, data: bytes.toString("base64") } };

  const text = textContent(bytes);

  return {
    path,
    size,
    content:
      text === null ? { kind: "binary" } : { kind: "text", text, version: contentVersion(bytes) },
  };
}

const byteOrderMark = Buffer.from([0xef, 0xbb, 0xbf]);

export async function writeWorkspaceFile(
  workspacePath: string,
  path: string,
  text: string,
  version: string | null,
): Promise<WorkspaceFileSave> {
  const written = Buffer.from(text, "utf8");

  if (written.length > maxFileBytes)
    throw new RepositoryError("This file is too large to save here (maximum 2 MiB).");

  const located = await resolvePath(workspacePath, path).catch((cause: unknown) =>
    hasErrorCode(cause, "ENOENT") ? null : fail(cause),
  );

  if (located === null) {
    if (version !== null) return { kind: "conflict", reason: "deleted" };

    const folder = await locate(workspacePath, dirname(path));
    const name = basename(path);

    if (name.toLowerCase() === ".git")
      throw new RepositoryError("Chef doesn't open Git's own files.");

    await writeFile(join(folder.filename, name), written, { flag: "wx" }).catch(fail);

    return { kind: "saved", version: contentVersion(written) };
  }

  if (!located.info.isFile()) throw new RepositoryError("This path is not a file.");

  return withFile(located.filename, constants.O_RDWR, async (handle) => {
    const current = await readBytes(handle, maxFileBytes);

    if (version !== null && (current === null || contentVersion(current) !== version))
      return { kind: "conflict", reason: "changed" };

    const marked = current?.subarray(0, byteOrderMark.length).equals(byteOrderMark) ?? false;
    const bytes = marked ? Buffer.concat([byteOrderMark, written]) : written;

    await handle.writeFile(bytes);
    await handle.truncate(bytes.length);

    return { kind: "saved", version: contentVersion(bytes) };
  });
}
