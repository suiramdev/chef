import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";

import { Effect, Option } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "../shared/errors";
import { withoutGitEnvironment } from "../shared/processes";

export interface TrashedEntry {
  readonly original: string;
  readonly trashed: string;
}

export class Trash {
  private readonly pending = new Set<string>();
  private emptying: Promise<void> | undefined;
  private again = false;

  constructor(
    private readonly folders: ReadonlyArray<string>,
    private readonly signal: AbortSignal,
    private readonly reportError: (cause: unknown) => void,
  ) {}

  // SAFETY: callers pass only entries Chef created inside its folders; renaming beside them never crosses file systems.
  async move(path: string): Promise<TrashedEntry | undefined> {
    const trash = join(dirname(path), ".trash");
    const trashed = join(trash, basename(path));
    this.pending.add(trashed);

    return runPromise(
      Effect.gen(function* () {
        yield* attempt(() => mkdir(trash, { recursive: true, mode: 0o700 }));
        const moved = yield* attempt(() => rename(path, trashed)).pipe(noneOnErrorCode("ENOENT"));

        return Option.isSome(moved) ? { original: path, trashed } : undefined;
      }).pipe(
        Effect.tap((entry) =>
          Effect.sync(() => {
            if (!entry) this.pending.delete(trashed);
          }),
        ),
        Effect.tapError(() => Effect.sync(() => this.pending.delete(trashed))),
      ),
    );
  }

  async restore(entry: TrashedEntry): Promise<void> {
    await rename(entry.trashed, entry.original);
    this.pending.delete(entry.trashed);
  }

  release(entries: ReadonlyArray<TrashedEntry>): void {
    for (const entry of entries) this.pending.delete(entry.trashed);
    this.empty();
  }

  empty(): void {
    if (this.emptying) {
      this.again = true;

      return;
    }

    this.emptying = this.drain()
      .catch((cause: unknown) => this.reportError(cause))
      .finally(() => {
        this.emptying = undefined;

        if (!this.again) return;
        this.again = false;
        this.empty();
      });
  }

  private async drain(): Promise<void> {
    for (const folder of this.folders) {
      const trash = join(folder, ".trash");
      const entries = await runPromise(
        attempt(() => readdir(trash)).pipe(noneOnErrorCode("ENOENT")),
      );

      for (const entry of Option.getOrElse(entries, () => [])) {
        const trashed = join(trash, entry);

        if (this.signal.aborted) return;
        if (this.pending.has(trashed)) continue;
        await discardTrashedFolder(trashed, this.signal).catch((cause: unknown) =>
          this.reportError(cause),
        );
      }
    }
  }
}

function git(directory: string, args: string[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = spawn("git", ["-C", directory, ...args], {
    env: {
      ...withoutGitEnvironment(process.env),
      GIT_TERMINAL_PROMPT: "0",
    },
    stdio: ["ignore", "pipe", "ignore"],
    detached: process.platform !== "win32",
  });

  let stdout = "";
  let failure: Error | undefined;
  const stop = () => {
    const pid = child.pid;

    if (pid === undefined) return;
    Effect.runSync(
      Effect.ignore(
        Effect.try(() => process.kill(process.platform === "win32" ? pid : -pid, "SIGKILL")),
      ),
    );
  };

  const timer = setTimeout(
    () => {
      failure = new Error("Git command timed out");
      stop();
    },
    signal ? 120000 : 5000,
  );

  signal?.addEventListener("abort", stop, { once: true });
  child.stdout.on("data", (data: Buffer) => {
    stdout += data.toString();
  });

  child.once("error", (error) => {
    failure = error;
  });

  child.once("close", (code) => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);

    if (signal?.aborted) reject(signal.reason);
    else if (failure || code !== 0) reject(failure ?? new Error("Git command failed"));
    else resolve(stdout.replace(/\r?\n$/, ""));
  });

  return promise;
}
// SAFETY: callers pass only folders Chef moved into its trash; Git prunes only worktrees whose folder is gone.

export function discardTrashedFolder(folder: string, signal: AbortSignal): Promise<void> {
  return runPromise(
    Effect.gen(function* () {
      const children = yield* attempt(() => readdir(folder, { withFileTypes: true })).pipe(
        Effect.orElseSucceed(() => []),
      );

      const repositories = new Set<string>();

      for (const child of children) {
        if (!child.isDirectory()) continue;
        const pointer = yield* attempt(() =>
          readFile(join(folder, child.name, ".git"), "utf8"),
        ).pipe(Effect.option);

        const gitDirectory = Option.getOrUndefined(pointer)?.match(/^gitdir: (.+)$/m)?.[1];

        if (gitDirectory && isAbsolute(gitDirectory))
          repositories.add(dirname(dirname(gitDirectory)));
      }

      for (const repository of repositories)
        yield* attempt(() => git(repository, ["worktree", "prune"], signal)).pipe(Effect.ignore);

      yield* attempt(() => rm(folder, { recursive: true, force: true }));
    }),
  );
}
