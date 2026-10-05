import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { userInfo } from "node:os";
import { isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import type { Database } from "@chef/database";
import type { TerminalEvent, TerminalSession } from "@chef/domain";
import type { TerminalReplay } from "@chef/protocol";
import { Effect, Either } from "effect";
import { spawn, type IDisposable, type IPty } from "node-pty";

import { attempt, hasErrorCode, runPromise } from "./errors";
import { linuxProcess, processTable, terminateTree, type ProcessIdentity } from "./processes";

const execute = promisify(execFile);

const chunkSize = 16_384;
const highWater = 256 * 1024;
const lowWater = 64 * 1024;

const launchMessage =
  "Couldn't start the terminal shell. Check your shell configuration and try again.";

const persistenceMessage =
  "The terminal has stopped, but its saved history may be incomplete. Check local storage before opening another terminal.";

export class TerminalError extends Error {}

// node-pty 1.1 exposes legacy EventEmitter methods at runtime, but omits them
// from IPty. Its Unix stream error handler requires a second listener to avoid
// throwing an asynchronous I/O error out of the daemon.
interface PtyErrorEvents {
  on(event: "error", listener: (cause: unknown) => void): void;
  removeListener(event: "error", listener: (cause: unknown) => void): void;
}

interface LiveTerminal {
  session: TerminalSession;
  pty: IPty;
  rootIdentity: ProcessIdentity | undefined;
  ownedProcesses: Map<number, ProcessIdentity>;
  committed: boolean;
  stopped: boolean;
  paused: boolean;
  sequence: number;
  queued: number;
  failure: unknown;
  exit: { exitCode: number; signal?: number } | undefined;
  exited: Promise<void>;
  resolveExit: () => void;
  tail: Promise<void>;
  release: () => void;
  stopping: Promise<void> | undefined;
  listeners: IDisposable[];
}

interface TerminalCallbacks {
  publish(event: TerminalEvent): void;
  snapshotChanged(): Promise<void>;
  reportError(cause: unknown): void;
}

export class TerminalManager {
  private readonly terminals = new Map<string, LiveTerminal>();
  private readonly opening = new Set<Promise<TerminalSession>>();
  private readonly failedSessions = new Set<string>();
  private closing = false;
  private closed: Promise<void> | undefined;

  constructor(
    private readonly database: Database,
    private readonly callbacks: TerminalCallbacks,
  ) {}

  open(
    threadId: string,
    cols: number,
    rows: number,
    repositoryId?: string,
  ): Promise<TerminalSession> {
    const operation = this.openTerminal(threadId, cols, rows, repositoryId);
    this.opening.add(operation);
    void operation.then(
      () => this.opening.delete(operation),
      () => this.opening.delete(operation),
    );

    return operation;
  }

  private async openTerminal(
    threadId: string,
    cols: number,
    rows: number,
    repositoryId?: string,
  ): Promise<TerminalSession> {
    this.ensureOpen();
    const thread = (await this.database.snapshot()).threads.find((item) => item.id === threadId);

    if (!thread) throw new TerminalError("This Thread no longer exists.");
    const workspace = repositoryId
      ? thread.workspaces.find((item) => item.repositoryId === repositoryId)
      : thread.workspaces.length === 1
        ? thread.workspaces[0]
        : undefined;

    if (!workspace)
      throw new TerminalError(
        thread.workspaces.length > 1
          ? "Choose a Repository workspace before opening a terminal."
          : "This Thread has no available Repository workspace.",
      );

    await runPromise(
      attempt(async () => {
        if ((await realpath(workspace.workspacePath)) !== workspace.workspacePath)
          throw new Error("Workspace path was redirected");

        if (!(await stat(workspace.workspacePath)).isDirectory())
          throw new Error("Not a directory");

        await access(workspace.workspacePath, constants.X_OK);
      }).pipe(
        Effect.mapError(
          () =>
            new TerminalError(
              "This Thread's workspace is unavailable. Restore it before opening a terminal.",
            ),
        ),
      ),
    );

    const shell = await runPromise(
      attempt(async () => {
        const executable =
          process.platform === "win32"
            ? (process.env.COMSPEC ?? "C:\\Windows\\System32\\cmd.exe")
            : (process.env.SHELL ?? userInfo().shell ?? "/bin/sh");

        if (!isAbsolute(executable) || !(await stat(executable)).isFile())
          throw new Error("Invalid shell");

        await access(executable, constants.X_OK);

        return executable;
      }).pipe(Effect.mapError(() => new TerminalError(launchMessage))),
    );

    this.ensureOpen();

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
    };

    for (const key of [
      "TMUX",
      "TMUX_PANE",
      "STY",
      "WINDOW",
      "WINDOWID",
      "TERMCAP",
      "COLUMNS",
      "LINES",
      "GIT_ALTERNATE_OBJECT_DIRECTORIES",
      "GIT_CONFIG",
      "GIT_CONFIG_PARAMETERS",
      "GIT_CONFIG_COUNT",
      "GIT_OBJECT_DIRECTORY",
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_IMPLICIT_WORK_TREE",
      "GIT_GRAFT_FILE",
      "GIT_INDEX_FILE",
      "GIT_NO_REPLACE_OBJECTS",
      "GIT_REPLACE_REF_BASE",
      "GIT_PREFIX",
      "GIT_SHALLOW_FILE",
      "GIT_COMMON_DIR",
    ])
      delete env[key];

    const spawned = Either.try(() =>
      spawn(shell, process.platform === "win32" ? [] : ["-i"], {
        cwd: workspace.workspacePath,
        cols,
        rows,
        name: "xterm-256color",
        env,
      }),
    );

    if (Either.isLeft(spawned)) {
      this.callbacks.reportError(spawned.left);

      throw new TerminalError(launchMessage);
    }

    const pty = spawned.right;
    const gate = Promise.withResolvers<void>();
    const exited = Promise.withResolvers<void>();
    const terminal: LiveTerminal = {
      session: {
        id: randomUUID(),
        threadId,
        repositoryId: workspace.repositoryId,
        kind: "terminal",
        executionId: randomUUID(),
        status: "running",
        exitCode: null,
      },
      pty,
      rootIdentity: undefined,
      ownedProcesses: new Map(),
      committed: false,
      stopped: false,
      paused: true,
      sequence: 0,
      queued: 0,
      failure: undefined,
      exit: undefined,
      exited: exited.promise,
      resolveExit: exited.resolve,
      tail: gate.promise,
      release: gate.resolve,
      stopping: undefined,
      listeners: [],
    };

    this.terminals.set(terminal.session.id, terminal);
    terminal.listeners.push(pty.onData((data) => this.onData(terminal, data)));
    terminal.listeners.push(pty.onExit((exit) => this.onExit(terminal, exit)));
    // SAFETY: node-pty's UnixTerminal and WindowsTerminal extend its EventEmitter-backed Terminal.
    const errorEvents = pty as IPty & PtyErrorEvents;
    const onError = (cause: unknown) => {
      // UnixTerminal treats EAGAIN as a transient read and EIO as PTY EOF.
      // Neither is a failed Session: onExit supplies the actual shell exit status.
      if (
        process.platform !== "win32" &&
        (hasErrorCode(cause, "EAGAIN") || hasErrorCode(cause, "EIO"))
      )
        return;

      this.persistenceFailed(terminal, cause);
    };

    errorEvents.on("error", onError);
    terminal.listeners.push({ dispose: () => errorEvents.removeListener("error", onError) });

    return runPromise(
      attempt(async () => {
        pty.pause();
        await this.awaitLaunch(terminal, shell);
        this.ensureOpen();

        if (terminal.exit || terminal.stopped || terminal.failure)
          throw new TerminalError(launchMessage);

        await this.database.createTerminalSession(terminal.session);
        terminal.committed = true;
        await this.callbacks.snapshotChanged();
        terminal.release();

        if (this.closing || terminal.exit) {
          await this.stop(terminal);

          throw new TerminalError(
            this.closing ? "The local service is shutting down." : launchMessage,
          );
        }

        terminal.paused = false;
        terminal.pty.resume();

        return terminal.session;
      }).pipe(
        Effect.catchAll((cause) =>
          attempt(async () => {
            terminal.release();
            await this.stop(terminal);

            if (cause instanceof TerminalError) throw cause;
            this.callbacks.reportError(cause);

            throw new TerminalError("Couldn't save the terminal session. Try opening it again.");
          }),
        ),
      ),
    );
  }

  private async awaitLaunch(terminal: LiveTerminal, shell: string): Promise<void> {
    if (process.platform === "win32") return; // CreateProcess reports launch failures synchronously.
    const executable = await realpath(shell);
    const deadline = Date.now() + 5000;

    // Unix forkpty returns before exec/chdir. Observe exec rather than recording a
    // running Session for an executable that the child could not actually start.
    while (!terminal.exit && Date.now() < deadline) {
      const launched = await runPromise(
        attempt(async () => {
          if (!terminal.rootIdentity) {
            terminal.rootIdentity =
              process.platform === "linux"
                ? await linuxProcess(terminal.pty.pid)
                : (await processTable()).find((entry) => entry.pid === terminal.pty.pid);

            // Before exec, forkpty's child may still report its caller's session.
            if (terminal.rootIdentity) terminal.rootIdentity.session = "0";
          }

          if (process.platform === "linux")
            return (await realpath(`/proc/${terminal.pty.pid}/exe`)) === executable;

          const { stdout } = await execute(
            "/bin/ps",
            ["-p", String(terminal.pty.pid), "-o", "comm="],
            { timeout: 1000 },
          );

          return stdout.trim() === shell || stdout.trim() === executable;
        }).pipe(
          Effect.catchIf(
            (cause) =>
              hasErrorCode(cause, "ENOENT") ||
              hasErrorCode(cause, "ESRCH") ||
              process.platform !== "linux",
            () => Effect.succeed(false),
          ),
        ),
      );

      if (launched) {
        const current =
          process.platform === "linux"
            ? await linuxProcess(terminal.pty.pid)
            : (await processTable()).find((entry) => entry.pid === terminal.pty.pid);

        if (
          !current ||
          (process.platform === "linux" && current.session === "0") ||
          (terminal.rootIdentity && terminal.rootIdentity.identity !== current.identity)
        )
          throw new TerminalError(launchMessage);

        terminal.rootIdentity = current;

        return;
      }

      await Promise.race([terminal.exited, delay(10)]);
    }

    throw new TerminalError(launchMessage);
  }

  private onData(terminal: LiveTerminal, data: string): void {
    if (terminal.exit || terminal.failure) return;
    for (let offset = 0; offset < data.length;) {
      let end = Math.min(offset + chunkSize, data.length);
      const last = data.charCodeAt(end - 1);

      if (end < data.length && last >= 0xd800 && last <= 0xdbff) end--;
      const chunk = data.slice(offset, end);
      offset = end;
      terminal.queued += chunk.length;
      terminal.tail = terminal.tail.then(() =>
        runPromise(
          attempt(async () => {
            if (terminal.committed && !terminal.failure) {
              await this.persist(terminal, {
                sessionId: terminal.session.id,
                executionId: terminal.session.executionId,
                sequence: terminal.sequence + 1,
                type: "data",
                data: chunk,
              });
            }
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                terminal.queued -= chunk.length;
              }),
            ),
            Effect.zipRight(
              Effect.try({
                try: () => {
                  if (
                    terminal.paused &&
                    terminal.committed &&
                    !terminal.exit &&
                    !terminal.failure &&
                    terminal.queued <= lowWater
                  ) {
                    terminal.paused = false;
                    terminal.pty.resume();
                  }
                },
                catch: (cause) => cause,
              }),
            ),
            Effect.catchAll((cause) => Effect.sync(() => this.persistenceFailed(terminal, cause))),
          ),
        ),
      );
    }

    if (!terminal.paused && terminal.queued >= highWater) {
      terminal.paused = true;
      terminal.pty.pause();
    }
  }

  private onExit(terminal: LiveTerminal, exit: { exitCode: number; signal?: number }): void {
    terminal.exit = exit;
    terminal.resolveExit();
    terminal.tail = terminal.tail
      .then(async () => {
        if (!terminal.committed) return;
        const interrupted = terminal.stopped || Boolean(exit.signal) || Boolean(terminal.failure);
        await this.persist(terminal, {
          sessionId: terminal.session.id,
          executionId: terminal.session.executionId,
          sequence: terminal.sequence + 1,
          type: "exit",
          status: interrupted ? "interrupted" : "exited",
          exitCode: interrupted ? null : exit.exitCode,
        });

        await this.callbacks.snapshotChanged();
      })
      .catch((cause: unknown) => {
        terminal.failure = cause;
        this.callbacks.reportError(cause);
      });

    // Natural shell exit also releases remaining session children and listeners.
    void this.stop(terminal, false).catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private async persist(terminal: LiveTerminal, event: TerminalEvent): Promise<void> {
    await this.database.appendTerminalEvent(event);
    terminal.sequence = event.sequence;
    this.callbacks.publish(event);
  }

  private persistenceFailed(terminal: LiveTerminal, cause: unknown): void {
    terminal.failure = cause;
    this.callbacks.reportError(cause);
    void this.stop(terminal).catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private stop(terminal: LiveTerminal, interrupted = true): Promise<void> {
    if (interrupted && !terminal.exit) terminal.stopped = true;
    terminal.stopping ??= this.finish(terminal).catch((cause: unknown) => {
      terminal.stopping = undefined;

      throw cause;
    });

    return terminal.stopping;
  }

  private async finish(terminal: LiveTerminal): Promise<void> {
    await terminateTree(terminal.pty, terminal.rootIdentity, terminal.ownedProcesses);

    if (!terminal.exit) {
      terminal.paused = false;
      terminal.pty.resume();
      await runPromise(
        attempt(() => terminal.exited).pipe(
          Effect.timeoutFail({
            duration: "10 seconds",
            onTimeout: () => new TerminalError("Couldn't stop the terminal shell."),
          }),
        ),
      );
    }

    await terminal.tail;

    for (const listener of terminal.listeners) listener.dispose();
    this.terminals.delete(terminal.session.id);

    if (terminal.failure) {
      this.failedSessions.add(terminal.session.id);
      await this.callbacks.snapshotChanged();

      throw new TerminalError(persistenceMessage);
    }
  }

  projectSession(session: TerminalSession): TerminalSession {
    return this.failedSessions.has(session.id)
      ? { ...session, status: "interrupted", exitCode: null, failure: persistenceMessage }
      : session;
  }

  attach(sessionId: string, after: number, through?: number): Promise<TerminalReplay> {
    return runPromise(
      attempt(() => this.database.terminalReplay(sessionId, after, through)).pipe(
        Effect.map((replay) => ({ ...replay, session: this.projectSession(replay.session) })),
        Effect.mapError(
          () => new TerminalError("Couldn't restore this terminal session. Refresh and try again."),
        ),
      ),
    );
  }

  input(sessionId: string, data: string): void {
    const terminal = this.running(sessionId);
    const written = Either.try(() => terminal.pty.write(data));

    if (Either.isLeft(written))
      throw new TerminalError(
        "Couldn't send input to this terminal. Open a new terminal if it has stopped.",
      );
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const terminal = this.running(sessionId);
    const resized = Either.try(() => terminal.pty.resize(cols, rows));

    if (Either.isLeft(resized))
      throw new TerminalError(
        "Couldn't resize this terminal. Open a new terminal if it has stopped.",
      );
  }

  async terminate(sessionId: string): Promise<void> {
    const terminal = this.terminals.get(sessionId);

    if (terminal) {
      await this.stop(terminal);

      return;
    }

    await this.attach(sessionId, 0); // A retained stopped Session is already terminated.
  }

  close(): Promise<void> {
    this.closing = true;
    this.closed ??= this.closeAll();

    return this.closed;
  }

  private async closeAll(): Promise<void> {
    await Promise.allSettled(this.opening);
    const results = await Promise.allSettled(
      [...this.terminals.values()].map((terminal) => this.stop(terminal)),
    );

    const failure = results.find((result) => result.status === "rejected");

    if (failure?.status === "rejected") throw failure.reason;
  }

  private ensureOpen(): void {
    if (this.closing) throw new TerminalError("The local service is shutting down.");
  }

  private running(sessionId: string): LiveTerminal {
    this.ensureOpen();
    const terminal = this.terminals.get(sessionId);

    if (!terminal || !terminal.committed || terminal.exit || terminal.stopped || terminal.failure) {
      throw new TerminalError("This terminal is no longer running. Open a new terminal.");
    }

    return terminal;
  }
}
