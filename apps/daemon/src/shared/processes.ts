import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { Cause, Context, Effect, Exit, Result, Option, Semaphore } from "effect";

import { attempt, hasErrorCode, noneOnErrorCode, runPromise } from "./errors";

const execute = promisify(execFile);

export class ProcessTreeError extends Error {}

export type ProcessPool = "git" | "forge";

const permits: Record<ProcessPool, Semaphore.Semaphore> = {
  git: Semaphore.makeUnsafe(Math.min(8, Math.max(2, availableParallelism()))),
  forge: Semaphore.makeUnsafe(4),
};

// SAFETY: opening Missions fires Git and forge CLI lookups for each one; spawning them all at once blocked the daemon's event loop for seconds, so short tool runs queue for a few slots. Quick local Git and forge CLI lookups use separate pools so a slow network call never holds up the Git reads refresh-mission waits on. Wrap only a single process, never work that starts another limited one, or the slots can deadlock. An aborted signal also stops the wait for a slot.
export function limitedProcess<A>(
  pool: ProcessPool,
  start: () => Promise<A>,
  signal?: AbortSignal,
): Promise<A> {
  if (signal?.aborted) return Promise.reject(signal.reason);

  return Effect.runPromiseExit(permits[pool].withPermits(1)(attempt(start)), { signal }).then(
    Exit.match({
      onSuccess: (value) => value,
      onFailure: (cause) => Promise.reject(signal?.aborted ? signal.reason : Cause.squash(cause)),
    }),
  );
}

// SAFETY: user-triggered pull request actions provide false so they skip the forge pool rather than wait behind background lookups for a slot.
export const PooledForgeCalls = Context.Reference<boolean>("chef/PooledForgeCalls", {
  defaultValue: () => true,
});

export const forgeProcess = <A>(start: () => Promise<A>) =>
  Effect.gen(function* () {
    const pooled = yield* PooledForgeCalls;

    return yield* attempt(() => (pooled ? limitedProcess("forge", start) : start()));
  });

const unpooledGitCommands = new Set(["push", "fetch", "pull", "clone", "ls-remote", "commit"]);

// SAFETY: network Git, worktree checkouts and removals, and commits (which run hooks) can take minutes, so they skip the local Git pool rather than hold one of its slots.
export function gitProcess<A>(
  args: ReadonlyArray<string>,
  start: () => Promise<A>,
  signal?: AbortSignal,
): Promise<A> {
  const [command = "", subcommand] = args;

  return unpooledGitCommands.has(command) ||
    (command === "worktree" && (subcommand === "add" || subcommand === "remove"))
    ? start()
    : limitedProcess("git", start, signal);
}

// SAFETY: an inherited GIT_DIR, GIT_WORK_TREE or GIT_INDEX_FILE would point child Git commands at another repository.
export function withoutGitEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(environment).filter(
      ([key]) => !(process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"),
    ),
  );
}

export interface ProcessIdentity {
  pid: number;
  parent: number;
  session: string;
  identity: string;
  state: string;
}

export function linuxProcess(pid: number): Promise<ProcessIdentity | undefined> {
  return runPromise(
    attempt(() => readFile(`/proc/${pid}/stat`, "utf8")).pipe(
      Effect.map((contents): ProcessIdentity => {
        const fields = contents
          .slice(contents.lastIndexOf(")") + 2)
          .trim()
          .split(/\s+/);

        return {
          pid,
          parent: Number(fields[1]),
          session: fields[3]!,
          identity: fields[19]!,
          state: fields[0]!,
        };
      }),
      noneOnErrorCode("ENOENT"),
      noneOnErrorCode("ESRCH"),
      Effect.map((value) => Option.getOrUndefined(Option.flatten(value))),
    ),
  );
}

export async function processTable(): Promise<ProcessIdentity[]> {
  if (process.platform === "linux") {
    const entries = await readdir("/proc");
    const processes = await Promise.all(
      entries.filter((entry) => /^\d+$/.test(entry)).map((entry) => linuxProcess(Number(entry))),
    );

    return processes.filter((entry): entry is ProcessIdentity => entry !== undefined);
  }

  const { stdout } = await execute("/bin/ps", ["-axo", "pid=,ppid=,sess=,stat=,lstart="], {
    timeout: 5000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, LC_ALL: "C" },
  });

  return stdout
    .trim()
    .split("\n")
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/.exec(line);

      return match
        ? [
            {
              pid: Number(match[1]),
              parent: Number(match[2]),
              session: match[3]!,
              state: match[4]!,
              identity: match[5]!.trim(),
            },
          ]
        : [];
    });
}

function alive(entry: ProcessIdentity): boolean {
  return !entry.state.startsWith("Z") && !entry.state.startsWith("X");
}

async function signalProcess(entry: ProcessIdentity, signal: NodeJS.Signals): Promise<void> {
  // SAFETY: recheck identity so cleanup never signals an unrelated process that reused a PID.
  const current =
    process.platform === "linux"
      ? await linuxProcess(entry.pid)
      : (await processTable()).find((item) => item.pid === entry.pid);

  if (!current || current.identity !== entry.identity || !alive(current)) return;
  await runPromise(
    Effect.try({ try: () => process.kill(entry.pid, signal), catch: (cause) => cause }).pipe(
      noneOnErrorCode("ESRCH"),
      Effect.asVoid,
    ),
  );
}

export async function terminateTree(
  pty: { pid: number; kill(): void | boolean },
  rootIdentity: ProcessIdentity | undefined,
  owned: Map<number, ProcessIdentity>,
): Promise<void> {
  if (process.platform === "win32") {
    await runPromise(
      attempt(() =>
        execute("missionkill.exe", ["/pid", String(pty.pid), "/T", "/F"], { timeout: 10_000 }),
      ).pipe(
        Effect.catch((cause) => {
          const exists = Result.try(() => process.kill(pty.pid, 0));

          return Result.isFailure(exists) && hasErrorCode(exists.failure, "ESRCH")
            ? Effect.void
            : Effect.fail(cause);
        }),
      ),
    );

    pty.kill();

    return;
  }

  const frozen = new Map<number, ProcessIdentity>();
  const deadline = Date.now() + 10_000;
  const session = process.platform === "linux" ? String(pty.pid) : rootIdentity?.session;
  await runPromise(
    attempt(async () => {
      for (;;) {
        const table = await processTable();
        const currentRoot = table.find((entry) => entry.pid === pty.pid);

        const rootMatches =
          rootIdentity !== undefined && currentRoot?.identity === rootIdentity.identity;

        const members = new Set<number>();

        if (rootMatches) members.add(pty.pid);

        for (const entry of table)
          if (owned.get(entry.pid)?.identity === entry.identity) members.add(entry.pid);

        const sessionIsObserved =
          session &&
          session !== "0" &&
          (rootMatches ||
            (!currentRoot &&
              rootIdentity !== undefined &&
              (process.platform === "linux" ||
                table.some((entry) => members.has(entry.pid) && entry.session === session))));

        let expanded = true;

        while (expanded) {
          expanded = false;

          for (const entry of table) {
            if (
              !members.has(entry.pid) &&
              (members.has(entry.parent) || (sessionIsObserved && entry.session === session))
            ) {
              members.add(entry.pid);
              expanded = true;
            }
          }
        }

        const discovered = table.filter(
          (entry) =>
            members.has(entry.pid) &&
            alive(entry) &&
            frozen.get(entry.pid)?.identity !== entry.identity,
        );

        if (discovered.length === 0) break;
        for (const entry of discovered) {
          owned.set(entry.pid, entry);
          frozen.set(entry.pid, entry);
          await signalProcess(entry, "SIGSTOP");
        }

        if (Date.now() > deadline) throw new ProcessTreeError("Couldn't stop the owned processes.");
      }

      const root = owned.get(pty.pid);

      for (const entry of owned.values()) {
        if (entry.pid !== pty.pid) await signalProcess(entry, "SIGKILL");
      }

      if (root) await signalProcess(root, "SIGKILL");

      for (;;) {
        const remaining = (await processTable()).some((entry) => {
          const previous = owned.get(entry.pid);

          return previous?.identity === entry.identity && alive(entry);
        });

        if (!remaining) return;
        if (Date.now() > deadline) throw new ProcessTreeError("Couldn't stop the owned processes.");
        await delay(20);
      }
    }).pipe(
      Effect.ensuring(
        Effect.promise(async () => {
          const resumed = await Promise.allSettled(
            [...frozen.values()].map((entry) => signalProcess(entry, "SIGCONT")),
          );

          const failures = resumed
            .filter((result) => result.status === "rejected")
            .map((result) => result.reason);

          if (failures.length)
            throw new AggregateError(failures, "Couldn't release stopped processes.");
        }),
      ),
    ),
  );
}
