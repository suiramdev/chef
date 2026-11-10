import type { MissionWorkspace, WorkspaceFileDiff } from "@chef/domain";
import { Effect } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt, hasErrorCode, runPromise } from "../shared/errors";
import { changedFiles } from "./changes";
import { git, maxFileBytes } from "./git";
import { workingContent, textContent } from "./working-files";

async function conflictOriginal(
  workspacePath: string,
  path: string,
  signal: AbortSignal,
): Promise<Buffer> {
  const entries = (await git(workspacePath, ["ls-files", "--stage", "-z", "--", path], signal))
    .toString("utf8")
    .split("\0");

  const ours = entries.some((entry) => entry.split("\t")[0]?.split(" ")[2] === "2");

  return ours ? git(workspacePath, ["show", `:2:${path}`], signal) : Buffer.alloc(0);
}

export function readWorkspaceFileDiff(
  workspace: MissionWorkspace,
  path: string,
  staged: boolean,
  signal: AbortSignal,
): Promise<WorkspaceFileDiff> {
  return runPromise(
    attempt(async () => {
      // SAFETY: path is renderer-supplied; it must match an actual changed file.
      const file = (await changedFiles(workspace, signal)).find(
        (item) => item.path === path && item.staged === staged,
      );

      if (!file)
        throw new RepositoryError(
          "This file's changes are no longer available. Refresh changes and select it again.",
        );

      const originalPath = file.originalPath ?? file.path;
      const original =
        file.status === "added" || file.status === "untracked"
          ? Buffer.alloc(0)
          : file.status === "conflicted"
            ? await conflictOriginal(workspace.workspacePath, originalPath, signal)
            : await git(
                workspace.workspacePath,
                ["show", staged ? `HEAD:${originalPath}` : `:${originalPath}`],
                signal,
              );

      const modified = staged
        ? file.status === "deleted"
          ? Buffer.alloc(0)
          : await git(workspace.workspacePath, ["show", `:${file.path}`], signal)
        : await workingContent(workspace.workspacePath, file);

      if (original.length > maxFileBytes || modified.length > maxFileBytes)
        throw new RepositoryError(
          "This file is too large to display (maximum 2 MiB). Review it in your local editor.",
        );

      return {
        repositoryId: workspace.repositoryId,
        file,
        original: textContent(original),
        modified: textContent(modified),
      };
    }).pipe(
      Effect.mapError((cause) =>
        cause instanceof RepositoryError
          ? cause
          : hasErrorCode(cause, "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
            ? new RepositoryError(
                "This file is too large to display (maximum 2 MiB). Review it in your local editor.",
              )
            : new RepositoryError(
                "Couldn't read this file's diff. It may have changed or become unavailable. Refresh changes and try again.",
              ),
      ),
    ),
  );
}
