import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { Effect, Either, Option, Schema } from "effect";

import { attempt, hasErrorCode, noneOnErrorCode, runPromise } from "./errors";

const execute = promisify(execFile);

const isNoMatchingProcess = Schema.is(
  Schema.Struct({ code: Schema.Literal(1), stderr: Schema.Literal("") }),
);

const stableStartTimeFormat = { LC_ALL: "C", TZ: "UTC" };
const psNoTerminal = "??";

export class ProcessTreeError extends Error {}

export interface ProcessIdentity {
  pid: number;
  parent: number;
  group: string;
  session: string | undefined;
  terminal: string | undefined;
  identity: string;
  state: string;
}

async function ps(selection: string[]): Promise<ProcessIdentity[]> {
  const { stdout } = await execute(
    "/bin/ps",
    [...selection, "-o", "pid=,ppid=,pgid=,tdev=,stat=,lstart="],
    {
      timeout: 5000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, ...stableStartTimeFormat },
    },
  );

  return stdout
    .trim()
    .split("\n")
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/.exec(line);

      return match
        ? [
            {
              pid: Number(match[1]),
              parent: Number(match[2]),
              group: match[3]!,
              session: undefined,
              terminal: match[4] === psNoTerminal ? undefined : match[4]!,
              state: match[5]!,
              identity: match[6]!.trim(),
            },
          ]
        : [];
    });
}

function linuxProcess(pid: number): Promise<ProcessIdentity | undefined> {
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
          group: fields[2]!,
          session: fields[3]!,
          terminal: undefined,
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

export function processIdentity(pid: number): Promise<ProcessIdentity | undefined> {
  if (process.platform === "linux") return linuxProcess(pid);

  return runPromise(
    attempt(() => ps(["-p", String(pid)])).pipe(
      Effect.map((entries) => Option.fromNullable(entries.find((entry) => entry.pid === pid))),
      Effect.catchIf(isNoMatchingProcess, () => Effect.succeedNone),
      Effect.map(Option.getOrUndefined),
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

  return ps(["-ax"]);
}

function alive(entry: ProcessIdentity): boolean {
  return !entry.state.startsWith("Z") && !entry.state.startsWith("X");
}

async function signalProcess(entry: ProcessIdentity, signal: NodeJS.Signals): Promise<void> {
  // SAFETY: recheck identity so cleanup never signals an unrelated process that reused a PID.
  const current = await processIdentity(entry.pid);

  if (!current || current.identity !== entry.identity || !alive(current)) return;
  await runPromise(
    Effect.try({ try: () => process.kill(entry.pid, signal), catch: (cause) => cause }).pipe(
      noneOnErrorCode("ESRCH"),
      Effect.asVoid,
    ),
  );
}

async function sessionTerminal(root: ProcessIdentity): Promise<string | undefined> {
  if (root.terminal === undefined || !root.state.slice(1).includes("s")) return undefined;
  const current = await processIdentity(root.pid);

  return current?.identity === root.identity && current.terminal === root.terminal
    ? root.terminal
    : undefined;
}

export async function terminateTree(
  pty: { pid: number; kill(): void | boolean },
  rootIdentity: ProcessIdentity | undefined,
  owned: Map<number, ProcessIdentity>,
): Promise<void> {
  if (process.platform === "win32") {
    await runPromise(
      attempt(() =>
        execute("taskkill.exe", ["/pid", String(pty.pid), "/T", "/F"], { timeout: 10_000 }),
      ).pipe(
        Effect.catchAll((cause) => {
          const exists = Either.try(() => process.kill(pty.pid, 0));

          return Either.isLeft(exists) && hasErrorCode(exists.left, "ESRCH")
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
  const leader = String(pty.pid);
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

        const reparentedScope = process.platform === "linux" ? "session" : "group";
        const leaderIsObserved =
          rootMatches ||
          (!currentRoot &&
            rootIdentity !== undefined &&
            (process.platform === "linux" ||
              table.some((entry) => members.has(entry.pid) && entry.group === leader)));

        const terminal =
          process.platform === "darwin" && rootMatches && currentRoot
            ? await sessionTerminal(currentRoot)
            : undefined;

        let expanded = true;

        while (expanded) {
          expanded = false;

          for (const entry of table) {
            if (
              !members.has(entry.pid) &&
              (members.has(entry.parent) ||
                (leaderIsObserved && entry[reparentedScope] === leader) ||
                (terminal !== undefined && entry.terminal === terminal))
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
