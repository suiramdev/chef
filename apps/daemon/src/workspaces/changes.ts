import { dirname } from "node:path";

import type {
  ChangedFile,
  MissionWorkspace,
  WorkspaceBranch,
  WorkspaceChanges,
  WorkspaceComparison,
} from "@chef/domain";
import { Effect, Result } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt, hasErrorCode, runPromise } from "../shared/errors";
import { assertWorkspace, git, maxStatusBytes, gitText } from "./git";
import { workingFilename, assertWorkingParent, workingContent, textContent } from "./working-files";

const statuses: Readonly<Record<string, ChangedFile["status"]>> = {
  A: "added",
  D: "deleted",
  R: "renamed",
  C: "copied",
};

export async function changedFiles(
  workspace: MissionWorkspace,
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

  const decoded = Result.try(() => new TextDecoder("utf-8", { fatal: true }).decode(output));

  if (Result.isFailure(decoded))
    throw new RepositoryError(
      "Some changed filenames use an unsupported encoding. Rename them with your local Git tools, then refresh changes.",
    );

  const records = decoded.success.split("\0");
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

async function workspaceLineChanges(
  workspace: MissionWorkspace,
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
      ).pipe(Effect.catch(() => Effect.succeed(new Map<string, NumstatEntry>()))),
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
        }).pipe(Effect.result),
      );

      lineChanges = Result.isSuccess(counted) ? counted.success : null;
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
  workspace: MissionWorkspace,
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

export async function compareWorkspace(
  workspace: MissionWorkspace,
  base: string | null,
  signal: AbortSignal,
): Promise<WorkspaceComparison> {
  const path = workspace.workspacePath;
  const files = await changedFiles(workspace, signal);
  const refs = base
    ? await Promise.all(
        [`refs/remotes/origin/${base}`, `refs/heads/${base}`].map((ref) =>
          gitText(path, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], signal),
        ),
      )
    : [];

  const bases = refs.filter(Boolean);
  const fork = bases.length ? await gitText(path, ["merge-base", "HEAD", ...bases], signal) : "";

  if (!fork)
    throw new RepositoryError(
      "Couldn't find where this branch left its base branch. Choose the project's base branch in Settings.",
    );

  const tracked = parseNumstat(
    await git(
      path,
      [
        "diff",
        "--numstat",
        "-z",
        "--no-ext-diff",
        "--no-textconv",
        "--find-renames",
        "--ignore-submodules=all",
        fork,
        "--",
      ],
      signal,
      maxStatusBytes,
      15_000,
    ),
  );

  const untracked = await workspaceLineChanges(
    workspace,
    files.filter((file) => file.status === "untracked"),
    signal,
  );

  const changes = [...tracked.values(), ...untracked].map(({ lineChanges }) => lineChanges);

  return {
    changedFiles: changes.length,
    additions: changes.reduce((total, lines) => total + (lines?.additions ?? 0), 0),
    deletions: changes.reduce((total, lines) => total + (lines?.deletions ?? 0), 0),
  };
}

export function readWorkspaceChanges(
  workspace: MissionWorkspace,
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
