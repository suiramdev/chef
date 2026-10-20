import { constants } from "node:fs";
import { lstat, open, readlink, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import type {
  ChangedFile,
  ThreadWorkspace,
  WorkspaceBranch,
  WorkspaceChanges,
  WorkspaceFileDiff,
} from "@chef/domain";
import { Effect, Either } from "effect";

import { attempt, hasErrorCode, runPromise } from "./errors";
import { RepositoryError } from "./projects";
import { execute } from "./tools";

const maxFileBytes = 2 * 1024 * 1024;
const maxStatusBytes = 16 * 1024 * 1024;

export async function git(
  workspacePath: string,
  args: string[],
  signal: AbortSignal,
  maxBuffer = maxFileBytes,
  timeout = 5000,
): Promise<Buffer> {
  const { stdout } = await execute(
    "git",
    ["--literal-pathspecs", "-C", workspacePath, "-c", "core.fsmonitor=false", ...args],
    {
      encoding: "buffer",
      timeout,
      maxBuffer,
      signal,
      killSignal: "SIGKILL",
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !(process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"),
          ),
        ),
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
        GCM_INTERACTIVE: "never",
      },
    },
  );

  return stdout;
}

export async function assertWorkspace(
  workspace: ThreadWorkspace,
  signal: AbortSignal,
): Promise<void> {
  if ((await realpath(workspace.workspacePath)) !== workspace.workspacePath)
    throw new RepositoryError(
      "This Thread checkout has moved. Restore its original path, then refresh.",
    );

  const root = (await git(workspace.workspacePath, ["rev-parse", "--show-toplevel"], signal))
    .toString("utf8")
    .replace(/\r?\n$/, "");

  if ((await realpath(root)) !== workspace.workspacePath)
    throw new RepositoryError(
      "This Thread checkout has moved. Restore its original path, then refresh.",
    );
}

const statuses: Readonly<Record<string, ChangedFile["status"]>> = {
  A: "added",
  D: "deleted",
  R: "renamed",
  C: "copied",
};

export async function changedFiles(
  workspace: ThreadWorkspace,
  signal: AbortSignal,
): Promise<ChangedFile[]> {
  await assertWorkspace(workspace, signal);
  const output = await runPromise(
    attempt(() =>
      git(
        workspace.workspacePath,
        ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--renames"],
        signal,
        maxStatusBytes,
      ),
    ).pipe(
      Effect.mapError((cause) =>
        hasErrorCode(cause, "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
          ? new RepositoryError(
              "This workspace has too many changed paths to display (status exceeds 16 MiB). Review its changes in Git.",
            )
          : cause,
      ),
    ),
  );

  const decoded = Either.try(() => new TextDecoder("utf-8", { fatal: true }).decode(output));

  if (Either.isLeft(decoded))
    throw new RepositoryError(
      "Some changed filenames use an unsupported encoding. Rename them with your local Git tools, then refresh changes.",
    );

  const records = decoded.right.split("\0");
  const files: ChangedFile[] = [];

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];

    if (!record) continue;
    const code = record.slice(0, 2);
    const path = record.slice(3);
    const originalPath = /[RC]/.test(code) ? (records[++index] ?? null) : null;

    if (!path || (/[RC]/.test(code) && !originalPath)) throw new Error("Invalid Git status record");
    if (code === "??") {
      files.push({ path, originalPath: null, status: "untracked", staged: false });
    } else if (code.includes("U") || code === "AA" || code === "DD") {
      files.push({ path, originalPath: null, status: "conflicted", staged: false });
    } else {
      const [staged, unstaged] = code;

      if (staged && staged !== " ")
        files.push({
          path,
          originalPath: /[RC]/.test(staged) ? originalPath : null,
          status: statuses[staged] ?? "modified",
          staged: true,
        });

      if (unstaged && unstaged !== " ")
        files.push({
          path,
          originalPath: /[RC]/.test(unstaged) ? originalPath : null,
          status: statuses[unstaged] ?? "modified",
          staged: false,
        });
    }
  }

  return files;
}

type LineChanges = WorkspaceChanges["files"][number]["lineChanges"];

type NumstatEntry = { originalPath: string | null; lineChanges: LineChanges };

function parseNumstat(output: Buffer): Map<string, NumstatEntry> {
  const records = new TextDecoder("utf-8", { fatal: true }).decode(output).split("\0");
  const entries = new Map<string, NumstatEntry>();

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];

    if (!record) continue;
    const firstTab = record.indexOf("\t");
    const secondTab = record.indexOf("\t", firstTab + 1);

    if (firstTab < 0 || secondTab < 0) throw new Error("Invalid Git numstat record");
    const added = record.slice(0, firstTab);
    const removed = record.slice(firstTab + 1, secondTab);
    let path = record.slice(secondTab + 1);
    let originalPath: string | null = null;

    if (!path) {
      originalPath = records[++index] ?? null;
      path = records[++index] ?? "";

      if (!originalPath || !path) throw new Error("Invalid Git numstat rename");
    }

    let lineChanges: LineChanges = null;

    if (added !== "-" || removed !== "-") {
      const additions = Number(added);
      const deletions = Number(removed);

      if (
        !/^\d+$/.test(added) ||
        !/^\d+$/.test(removed) ||
        !Number.isSafeInteger(additions) ||
        !Number.isSafeInteger(deletions)
      )
        throw new Error("Invalid Git line counts");

      lineChanges = { additions, deletions };
    }

    entries.set(path, { originalPath, lineChanges });
  }

  return entries;
}

function workingFilename(workspacePath: string, path: string): string {
  const filename = resolve(workspacePath, path);
  const location = relative(workspacePath, filename);

  if (!location || location === ".." || location.startsWith(`..${sep}`) || isAbsolute(location))
    throw new Error("File path is outside the workspace");

  return filename;
}

async function assertWorkingParent(workspacePath: string, filename: string): Promise<void> {
  let directory = dirname(filename);

  while (true) {
    const canonical = await runPromise(attempt(() => realpath(directory)).pipe(Effect.either));

    if (Either.isRight(canonical)) {
      if (canonical.right !== directory)
        throw new RepositoryError(
          "This file's directory was redirected. Restore it, then refresh.",
        );

      return;
    }

    if (!hasErrorCode(canonical.left, "ENOENT") || directory === workspacePath)
      throw canonical.left;

    const inspected = await runPromise(attempt(() => lstat(directory)).pipe(Effect.either));

    if (Either.isRight(inspected) || !hasErrorCode(inspected.left, "ENOENT"))
      throw new RepositoryError("This file's directory is unavailable. Restore it, then refresh.");

    directory = dirname(directory);
  }
}

async function workspaceLineChanges(
  workspace: ThreadWorkspace,
  files: ChangedFile[],
  signal: AbortSignal,
): Promise<WorkspaceChanges["files"]> {
  const safePaths = new Set<string>();
  const parents = new Map<string, Promise<boolean>>();

  for (const file of files) {
    if (file.staged || file.status === "conflicted" || file.status === "untracked") continue;
    const paths = [file.path, ...(file.originalPath ? [file.originalPath] : [])];

    for (const path of paths) {
      const filename = workingFilename(workspace.workspacePath, path);
      const parent = dirname(filename);
      let safe = parents.get(parent);

      if (!safe) {
        safe = runPromise(
          attempt(() => assertWorkingParent(workspace.workspacePath, filename)).pipe(
            Effect.match({ onFailure: () => false, onSuccess: () => true }),
          ),
        );

        parents.set(parent, safe);
      }

      if (await safe) safePaths.add(path);
    }
  }

  const numstat = async (staged: boolean): Promise<Map<string, NumstatEntry>> => {
    if (
      !files.some((file) => file.staged === staged && file.status !== "untracked") ||
      (!staged && safePaths.size === 0)
    )
      return new Map();

    return runPromise(
      attempt(async () =>
        parseNumstat(
          await git(
            workspace.workspacePath,
            [
              "diff",
              ...(staged ? ["--cached"] : []),
              "--numstat",
              "-z",
              "--no-ext-diff",
              "--no-textconv",
              "--find-renames",
              "--ignore-submodules=all",
              "--",
              ...(!staged ? safePaths : []),
            ],
            signal,
            maxStatusBytes,
          ),
        ),
      ).pipe(Effect.catchAll(() => Effect.succeed(new Map<string, NumstatEntry>()))),
    );
  };

  const [staged, unstaged] = await Promise.all([numstat(true), numstat(false)]);
  const enriched: WorkspaceChanges["files"][number][] = [];

  for (const file of files) {
    let lineChanges: LineChanges = null;

    if (file.status === "untracked") {
      const counted = await runPromise(
        attempt(async () => {
          const content = await workingContent(workspace.workspacePath, file);

          if (textContent(content) === null) return null;
          let additions = 0;

          for (const byte of content) if (byte === 10) additions += 1;
          if (content.length && content[content.length - 1] !== 10) additions += 1;

          return { additions, deletions: 0 };
        }).pipe(Effect.either),
      );

      lineChanges = Either.isRight(counted) ? counted.right : null;
    } else if (
      file.status !== "conflicted" &&
      (file.staged ||
        (safePaths.has(file.path) && (!file.originalPath || safePaths.has(file.originalPath))))
    ) {
      const entry = (file.staged ? staged : unstaged).get(file.path);

      if (entry?.originalPath === file.originalPath) lineChanges = entry.lineChanges;
    }

    enriched.push({ ...file, lineChanges });
  }

  return enriched;
}

export async function gitText(
  workspacePath: string,
  args: string[],
  signal: AbortSignal,
): Promise<string> {
  return runPromise(
    attempt(() => git(workspacePath, args, signal)).pipe(
      Effect.map((output) => output.toString("utf8").trim()),
      Effect.orElseSucceed(() => ""),
    ),
  );
}

export async function publishRemote(
  workspacePath: string,
  branch: string,
  signal: AbortSignal,
): Promise<string | null> {
  const configured =
    (await gitText(workspacePath, ["config", "--get", `branch.${branch}.pushRemote`], signal)) ||
    (await gitText(workspacePath, ["config", "--get", "remote.pushDefault"], signal)) ||
    (await gitText(workspacePath, ["config", "--get", `branch.${branch}.remote`], signal));

  if (configured && configured !== ".") return configured;
  const remotes = (await gitText(workspacePath, ["remote"], signal)).split("\n").filter(Boolean);

  return remotes.includes("origin") ? "origin" : remotes.length === 1 ? remotes[0]! : null;
}

async function readBranch(
  workspace: ThreadWorkspace,
  signal: AbortSignal,
): Promise<WorkspaceBranch> {
  const path = workspace.workspacePath;
  const name =
    (await gitText(path, ["symbolic-ref", "--quiet", "--short", "HEAD"], signal)) || null;

  const upstream = name
    ? (await gitText(
        path,
        ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
        signal,
      )) || null
    : null;

  const [ahead = 0, behind = 0] = upstream
    ? (await gitText(path, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], signal))
        .split(/\s+/)
        .map((count) => (/^\d+$/.test(count) ? Number(count) : 0))
    : [];

  const [hash, subject = "", message = ""] = (
    await gitText(path, ["log", "-1", "--format=%H%x00%s%x00%B"], signal)
  ).split("\0");

  return {
    name,
    upstream,
    publishRemote: name && !upstream ? await publishRemote(path, name, signal) : null,
    ahead,
    behind,
    lastCommit: hash ? { hash, subject, message: message.trim() } : null,
  };
}

export function readWorkspaceChanges(
  workspace: ThreadWorkspace,
  signal: AbortSignal,
): Promise<WorkspaceChanges> {
  return runPromise(
    attempt(async () => {
      const files = await changedFiles(workspace, signal);

      return {
        repositoryId: workspace.repositoryId,
        branch: await readBranch(workspace, signal),
        files: await workspaceLineChanges(workspace, files, signal),
      };
    }).pipe(
      Effect.mapError((cause) =>
        cause instanceof RepositoryError
          ? cause
          : new RepositoryError(
              "Couldn't read this workspace's Git changes. Check its path, permissions and Git installation, then refresh.",
            ),
      ),
    ),
  );
}

// SAFETY: never follow worktree symlinks to contents outside the Repository.
async function workingContent(workspacePath: string, file: ChangedFile): Promise<Buffer> {
  if (file.status === "deleted") return Buffer.alloc(0);
  const filename = workingFilename(workspacePath, file.path);

  await assertWorkingParent(workspacePath, filename);

  const inspected = await runPromise(attempt(() => lstat(filename)).pipe(Effect.either));

  if (Either.isLeft(inspected)) {
    if (file.status === "conflicted" && hasErrorCode(inspected.left, "ENOENT"))
      return Buffer.alloc(0);

    throw inspected.left;
  }

  const info = inspected.right;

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

function textContent(content: Buffer): string | null {
  if (content.includes(0)) return null;

  const decoded = Either.try(() => new TextDecoder("utf-8", { fatal: true }).decode(content));

  return Either.isRight(decoded) ? decoded.right : null;
}

export function workingText(workspacePath: string, file: ChangedFile): Promise<string | null> {
  return runPromise(
    attempt(() => workingContent(workspacePath, file)).pipe(
      Effect.map(textContent),
      Effect.orElseSucceed(() => null),
    ),
  );
}

export function readWorkspaceFileDiff(
  workspace: ThreadWorkspace,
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
