import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  access,
  constants,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";

import { worktreeFileProblem } from "@chef/domain";
import { Effect, Option } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "../shared/errors";
import {
  type ProcessIdentity,
  linuxProcess,
  processTable,
  terminateTree,
} from "../shared/processes";
import { git } from "./git";

const setupTimeoutMs = 10 * 60_000;
const outputInterval = 1_000;
const outputLimit = 8_000;
const streamGraceMs = 1_000;

const marker = async (workspacePath: string, signal: AbortSignal) =>
  join(await git(workspacePath, ["rev-parse", "--absolute-git-dir"], signal), "chef-needs-setup");

export async function requireSetup(workspacePath: string, signal: AbortSignal): Promise<void> {
  await writeFile(await marker(workspacePath, signal), "");
}

export async function needsSetup(workspacePath: string, signal: AbortSignal): Promise<boolean> {
  const file = await marker(workspacePath, signal);

  return runPromise(
    attempt(() => access(file)).pipe(noneOnErrorCode("ENOENT"), Effect.map(Option.isSome)),
  );
}

export async function finishSetup(workspacePath: string, signal: AbortSignal): Promise<void> {
  await rm(await marker(workspacePath, signal), { force: true });
}

function within(root: string, target: string): boolean {
  const path = relative(root, target);

  return (
    path !== ".." &&
    !path.startsWith(`..${sep}`) &&
    !isAbsolute(path) &&
    !path.split(sep).some((segment) => segment.toLowerCase() === ".git")
  );
}

const realOrMissing = (path: string) =>
  runPromise(
    attempt(() => realpath(path)).pipe(
      noneOnErrorCode("ENOENT"),
      noneOnErrorCode("ENOTDIR"),
      Effect.map((found) => Option.getOrNull(Option.flatten(found))),
    ),
  );

export type LocatedFile =
  | { readonly status: "found"; readonly path: string }
  | { readonly status: "missing" | "refused"; readonly path: null };

export async function locateFile(repositoryPath: string, file: string): Promise<LocatedFile> {
  if (worktreeFileProblem(file)) return { status: "refused", path: null };
  const root = await realpath(repositoryPath);
  const path = await realOrMissing(join(root, file));

  if (path === null) return { status: "missing", path: null };

  return path !== root && within(root, path)
    ? { status: "found", path }
    : { status: "refused", path: null };
}

export async function refusedFile(repositoryPath: string, file: string): Promise<string | null> {
  const problem = worktreeFileProblem(file);

  if (problem) return problem;
  if ((await realOrMissing(repositoryPath)) === null) return null;

  return (await locateFile(repositoryPath, file)).status === "refused"
    ? `${file} is a link that leaves the repository or enters .git.`
    : null;
}

const newEntry = <A>(create: () => Promise<A>) =>
  runPromise(attempt(create).pipe(noneOnErrorCode("EEXIST"), Effect.asVoid));

async function folderIn(workspace: string, parent: string, name: string): Promise<string | null> {
  const path = join(parent, name);

  await newEntry(() => mkdir(path));
  const real = await realOrMissing(path);

  return real !== null && within(workspace, real) && (await lstat(real)).isDirectory()
    ? real
    : null;
}

interface Roots {
  readonly repository: string;
  readonly workspace: string;
}

async function copyEntry(
  roots: Roots,
  source: string,
  parent: string,
  name: string,
  signal: AbortSignal,
): Promise<number> {
  signal.throwIfAborted();

  if (name.toLowerCase() === ".git") return 1;
  const entry = await lstat(source);

  if (entry.isDirectory()) {
    const folder = await folderIn(roots.workspace, parent, name);

    if (folder === null) return 1;
    let refused = 0;

    for (const child of await readdir(source))
      refused += await copyEntry(roots, join(source, child), folder, child, signal);

    return refused;
  }

  const destination = join(parent, name);

  if (entry.isSymbolicLink()) {
    const link = await readlink(source);
    const real = await realOrMissing(source);

    if (
      isAbsolute(link) ||
      !within(roots.repository, resolve(dirname(source), link)) ||
      (real !== null && !within(roots.repository, real))
    )
      return 1;

    await newEntry(() => symlink(link, destination));
  } else if (entry.isFile())
    await newEntry(() =>
      copyFile(source, destination, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE),
    );

  return 0;
}

async function copyInto(
  roots: Roots,
  source: string,
  file: string,
  signal: AbortSignal,
): Promise<number> {
  const target = relative(roots.workspace, join(roots.workspace, file));
  let parent = roots.workspace;

  for (const segment of dirname(target).split(sep)) {
    if (segment === ".") continue;
    const folder = await folderIn(roots.workspace, parent, segment);

    if (folder === null) return 1;
    parent = folder;
  }

  return copyEntry(roots, source, parent, basename(target), signal);
}

async function copyOne(
  repositoryPath: string,
  workspacePath: string,
  file: string,
  signal: AbortSignal,
): Promise<string | null> {
  const located = await locateFile(repositoryPath, file);

  if (located.status === "missing") return `${file} wasn't copied: it doesn't exist.`;

  if (located.path === null)
    return `${file} wasn't copied: it leaves the repository or enters .git.`;

  const roots = {
    repository: await realpath(repositoryPath),
    workspace: await realpath(workspacePath),
  };

  const refused = await copyInto(roots, located.path, file, signal);

  return refused === 0
    ? null
    : `${refused} ${refused === 1 ? "item" : "items"} in ${file} ${refused === 1 ? "wasn't" : "weren't"} copied: they lead outside the repository or the worktree, or enter .git.`;
}

export async function copyFiles(
  repositoryPath: string,
  workspacePath: string,
  files: ReadonlyArray<string>,
  signal: AbortSignal,
): Promise<ReadonlyArray<string>> {
  const problems: string[] = [];

  for (const file of files) {
    const problem = await copyOne(repositoryPath, workspacePath, file, signal).catch(
      (cause: NodeJS.ErrnoException) => {
        signal.throwIfAborted();

        return `${file} wasn't fully copied${cause.code ? ` (${cause.code})` : ""}.`;
      },
    );

    if (problem) problems.push(problem);
  }

  return problems;
}

export interface SetupResult {
  readonly output: string;
  readonly problem: string | null;
}

export async function runSetupCommand({
  command,
  cwd,
  environment,
  signal,
  onOutput,
  timeoutMs = setupTimeoutMs,
}: {
  readonly command: string;
  readonly cwd: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly signal: AbortSignal;
  readonly onOutput: (output: string) => void;
  readonly timeoutMs?: number;
}): Promise<SetupResult> {
  signal.throwIfAborted();
  const child = spawn(command, {
    cwd,
    env: { ...environment },
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
    windowsHide: true,
  });

  const { pid } = child;
  const closed = once(child, "close").then(
    () => undefined,
    () => undefined,
  );

  const ended = Promise.withResolvers<string | null>();
  let output = "";
  let shown = "";

  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => {
      output = (output + text).slice(-2 * outputLimit);
    });

  child.once("error", (cause) => ended.resolve(`couldn't start: ${cause.message}`));
  child.once("exit", (code, killed) => {
    if (code === null) ended.resolve(`was stopped by ${killed}`);
    else ended.resolve(code === 0 ? null : `failed with exit code ${code}`);
  });

  const printed = () => stripVTControlCharacters(output).slice(-outputLimit);
  const updates = setInterval(() => {
    const next = printed();

    if (next === shown) return;
    shown = next;
    onOutput(next);
  }, outputInterval);

  const root: Promise<ProcessIdentity | undefined> =
    pid === undefined || process.platform === "win32"
      ? Promise.resolve(undefined)
      : (process.platform === "linux"
          ? linuxProcess(pid)
          : processTable().then((table) => table.find((entry) => entry.pid === pid))
        ).catch(() => undefined);

  const finished = new AbortController();
  const stopped = Promise.withResolvers<"stopped">();
  const stop = () => stopped.resolve("stopped");

  signal.addEventListener("abort", stop, { once: true });

  if (signal.aborted) stop();

  const complete = async (): Promise<SetupResult> => {
    const outcome = await Promise.race([
      ended.promise,
      stopped.promise,
      delay(timeoutMs, "timeout" as const, { signal: finished.signal }),
    ]);

    if (outcome === "stopped" || outcome === "timeout") {
      if (pid !== undefined) {
        await terminateTree({ pid, kill: () => child.kill("SIGKILL") }, await root, new Map());

        if (process.platform !== "win32")
          await runPromise(
            Effect.try({ try: () => process.kill(-pid, "SIGKILL"), catch: (cause) => cause }).pipe(
              noneOnErrorCode("ESRCH"),
              noneOnErrorCode("EPERM"),
            ),
          );
      }

      await ended.promise;
      signal.throwIfAborted();
    }

    await Promise.race([closed, delay(streamGraceMs, undefined, { signal: finished.signal })]);

    return {
      output: printed(),
      problem:
        outcome === "timeout"
          ? `was stopped after ${Math.round(timeoutMs / 60_000)} minutes`
          : outcome,
    };
  };

  return complete().finally(() => {
    finished.abort();
    clearInterval(updates);
    signal.removeEventListener("abort", stop);
    child.stdout.destroy();
    child.stderr.destroy();
  });
}
