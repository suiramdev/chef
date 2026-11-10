import { constants } from "node:fs";
import { lstat, open, readlink, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import type { ChangedFile } from "@chef/domain";
import { Effect, Result } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt, hasErrorCode, runPromise } from "../shared/errors";
import { maxFileBytes } from "./git";

export function workingFilename(workspacePath: string, path: string): string {
  const filename = resolve(workspacePath, path);
  const location = relative(workspacePath, filename);

  if (!location || location === ".." || location.startsWith(`..${sep}`) || isAbsolute(location))
    throw new Error("File path is outside the workspace");

  return filename;
}

export async function assertWorkingParent(workspacePath: string, filename: string): Promise<void> {
  let directory = dirname(filename);

  while (true) {
    const canonical = await runPromise(attempt(() => realpath(directory)).pipe(Effect.result));

    if (Result.isSuccess(canonical)) {
      if (canonical.success !== directory)
        throw new RepositoryError(
          "This file's directory was redirected. Restore it, then refresh.",
        );

      return;
    }

    if (!hasErrorCode(canonical.failure, "ENOENT") || directory === workspacePath)
      throw canonical.failure;

    const inspected = await runPromise(attempt(() => lstat(directory)).pipe(Effect.result));

    if (Result.isSuccess(inspected) || !hasErrorCode(inspected.failure, "ENOENT"))
      throw new RepositoryError("This file's directory is unavailable. Restore it, then refresh.");

    directory = dirname(directory);
  }
}

// SAFETY: never follow worktree symlinks to contents outside the Repository.
export async function workingContent(workspacePath: string, file: ChangedFile): Promise<Buffer> {
  if (file.status === "deleted") return Buffer.alloc(0);
  const filename = workingFilename(workspacePath, file.path);

  await assertWorkingParent(workspacePath, filename);

  const inspected = await runPromise(attempt(() => lstat(filename)).pipe(Effect.result));

  if (Result.isFailure(inspected)) {
    if (file.status === "conflicted" && hasErrorCode(inspected.failure, "ENOENT"))
      return Buffer.alloc(0);

    throw inspected.failure;
  }

  const info = inspected.success;

  if (info.isSymbolicLink()) {
    const content = await readlink(filename, { encoding: "buffer" });

    if (content.length > maxFileBytes)
      throw new RepositoryError(
        "This file is too large to display (maximum 2 MiB). Review it in your local editor.",
      );

    return content;
  }

  if (!info.isFile())
    throw new RepositoryError(
      "This Git change is not a text file. Review submodule changes in Git.",
    );

  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => open(filename, constants.O_RDONLY | constants.O_NOFOLLOW)),
      (handle) =>
        attempt(async () => {
          const current = await handle.stat();

          if (current.size > maxFileBytes)
            throw new RepositoryError(
              "This file is too large to display (maximum 2 MiB). Review it in your local editor.",
            );

          if (!current.isFile())
            throw new RepositoryError("This Git change is not a text file. Review it in Git.");

          const content = Buffer.alloc(current.size + 1);
          let length = 0;

          while (length < content.length) {
            const { bytesRead } = await handle.read(content, length, content.length - length, null);

            if (bytesRead === 0) break;
            length += bytesRead;
          }

          if (length > current.size)
            throw new RepositoryError("This file changed while reading it. Refresh and try again.");

          return content.subarray(0, length);
        }),
      (handle) => attempt(() => handle.close()).pipe(Effect.orDie),
    ),
  );
}

export function textContent(content: Buffer): string | null {
  if (content.includes(0)) return null;

  const decoded = Result.try(() => new TextDecoder("utf-8", { fatal: true }).decode(content));

  return Result.isSuccess(decoded) ? decoded.success : null;
}

export function workingText(workspacePath: string, file: ChangedFile): Promise<string | null> {
  return runPromise(
    attempt(() => workingContent(workspacePath, file)).pipe(
      Effect.map(textContent),
      Effect.orElseSucceed(() => null),
    ),
  );
}
