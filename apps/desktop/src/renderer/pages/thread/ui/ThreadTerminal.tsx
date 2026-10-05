import type { Project, Session, Thread } from "@chef/domain";
import { terminalInputLimit } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useId, useRef, useState } from "react";

import { desktop, userMessage, useDesktopState } from "../../../shared/api";
import { connectTerminal, type TerminalConnection } from "../model/terminal-stream";

import "@xterm/xterm/css/xterm.css";

export function ThreadTerminals({
  thread,
  project,
  sessions,
}: {
  thread: Thread;
  project: Project;
  sessions: ReadonlyArray<Session>;
}) {
  const id = useId();
  const [selectedRepositoryId, setSelectedRepositoryId] = useState<string | null>(null);
  const repositoryId =
    thread.workspaces.length === 1
      ? thread.workspaces[0]?.repositoryId
      : thread.workspaces.find((workspace) => workspace.repositoryId === selectedRepositoryId)
          ?.repositoryId;

  const session = sessions.findLast(
    (item) =>
      item.repositoryId === repositoryId || (thread.workspaces.length === 1 && !item.repositoryId),
  );

  return (
    <div className="space-y-3">
      {thread.workspaces.length > 1 && (
        <div className="space-y-2">
          <label htmlFor={`${id}-terminal-repository`} className="text-sm font-medium">
            Terminal repository
          </label>
          <Select
            value={repositoryId ?? null}
            items={thread.workspaces.map((workspace) => ({
              value: workspace.repositoryId,
              label:
                project.repositories.find((repository) => repository.id === workspace.repositoryId)
                  ?.name ?? workspace.repositoryId,
            }))}
            onValueChange={setSelectedRepositoryId}
          >
            <SelectTrigger id={`${id}-terminal-repository`}>
              <SelectValue placeholder="Choose a workspace" />
            </SelectTrigger>
            <SelectContent>
              {thread.workspaces.map((workspace) => (
                <SelectItem key={workspace.repositoryId} value={workspace.repositoryId}>
                  {project.repositories.find(
                    (repository) => repository.id === workspace.repositoryId,
                  )?.name ?? workspace.repositoryId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {repositoryId ? (
        <ThreadTerminal
          key={`${thread.id}:${repositoryId}`}
          threadId={thread.id}
          repositoryId={repositoryId}
          session={session}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {thread.workspaces.length === 0
            ? "This thread has no prepared workspace. A terminal needs a Repository workspace."
            : "Choose an available workspace before opening a terminal."}
        </p>
      )}
    </div>
  );
}

function ThreadTerminal({
  threadId,
  repositoryId,
  session,
}: {
  threadId: string;
  repositoryId: string;
  session?: Session;
}) {
  const { refresh } = useDesktopState();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function open() {
    setOpening(true);
    setError(undefined);

    try {
      await desktop.openTerminal({
        type: "open-terminal",
        threadId,
        repositoryId,
        cols: 80,
        rows: 24,
      });

      // Identity comes from the authoritative snapshot, never a renderer-only panel.
      if (mounted.current) await refresh();
    } catch (cause) {
      if (mounted.current) setError(userMessage(cause));
    } finally {
      if (mounted.current) setOpening(false);
    }
  }

  return (
    <section aria-label="Terminal" tabIndex={-1} className="min-w-0 space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Terminal</h2>
        {!session && (
          <Button type="button" variant="outline" disabled={opening} onClick={() => void open()}>
            {opening ? "Opening terminal…" : "Open terminal"}
          </Button>
        )}
      </header>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {session ? (
        <TerminalSession
          key={`${session.id}:${session.executionId}`}
          session={session}
          opening={opening}
          onOpen={() => void open()}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Open a shell in this thread’s workspace. It keeps running when you leave this page.
        </p>
      )}
    </section>
  );
}

function TerminalSession({
  session,
  opening,
  onOpen,
}: {
  session: Session;
  opening: boolean;
  onOpen(): void;
}) {
  const keyboardHintId = useId();
  const host = useRef<HTMLDivElement>(null);
  const initialSession = useRef(session);
  const currentSession = useRef(session);
  const reconnect = useRef<(() => void) | null>(null);
  const syncInputAvailability = useRef<(() => void) | null>(null);
  const [connection, setConnection] = useState<TerminalConnection>("replaying");
  const [status, setStatus] = useState({ status: session.status, exitCode: session.exitCode });
  const [error, setError] = useState(session.failure);
  const [stopping, setStopping] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    if (currentSession.current.status !== "running" && session.status === "running") return;
    currentSession.current = session;
    setStatus({ status: session.status, exitCode: session.exitCode });
    syncInputAvailability.current?.();

    if (session.failure) setError(session.failure);
  }, [session]);

  useEffect(() => {
    const element = host.current;

    if (!element) return;
    mounted.current = true;
    let active = true;
    let ready = false;
    let frame = 0;
    let lastSize = "";
    const terminal = new Terminal({
      cursorBlink: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      screenReaderMode: true,
      scrollback: 5000,
      fontSize: 13,
      disableStdin: true,
    });

    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    terminal.textarea?.setAttribute("aria-label", "Terminal input");
    terminal.textarea?.setAttribute("aria-describedby", keyboardHintId);

    const updateInputAvailability = () => {
      const disabled = !ready || currentSession.current.status !== "running";
      terminal.options.disableStdin = disabled;

      if (terminal.textarea) terminal.textarea.disabled = disabled;
    };

    syncInputAvailability.current = updateInputAvailability;
    updateInputAvailability();

    terminal.attachCustomKeyEventHandler((event) => {
      if (
        event.key !== "Escape" ||
        !event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      )
        return true;

      if (event.type === "keydown") {
        event.preventDefault();
        const section = element.closest("section");
        const control = section?.querySelector<HTMLButtonElement>("button:not(:disabled)");
        (control ?? section)?.focus();
      }

      return false;
    });

    const theme = () => {
      const colors = getComputedStyle(element);
      terminal.options.theme = {
        background: colors.backgroundColor,
        foreground: colors.color,
        cursor: colors.color,
      };
    };

    theme();
    const themeObserver = new MutationObserver(theme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    const resize = () => {
      if (!active || element.clientWidth === 0 || element.clientHeight === 0) return;
      const dimensions = fit.proposeDimensions();

      if (!dimensions) return;
      const cols = Math.max(2, Math.min(500, dimensions.cols));
      const rows = Math.max(1, Math.min(300, dimensions.rows));

      if (terminal.cols !== cols || terminal.rows !== rows) terminal.resize(cols, rows);
      const size = `${cols}:${rows}`;

      if (!ready || currentSession.current.status !== "running" || lastSize === size) return;
      lastSize = size;
      void desktop
        .terminalCommand({ type: "terminal-resize", sessionId: session.id, cols, rows })
        .catch((cause) => {
          if (active) {
            lastSize = "";
            setError(userMessage(cause));
          }
        });
    };

    const resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(resize);
    });

    resizeObserver.observe(element);
    resize();

    // xterm consumes a page incrementally; its write callback provides backpressure
    // rather than storing the shell's entire output in React or xterm's write queue.
    const writes = new Set<() => void>();
    const stream = connectTerminal(initialSession.current, {
      write(data) {
        return new Promise<void>((resolve) => {
          writes.add(resolve);
          terminal.write(data, () => {
            writes.delete(resolve);
            resolve();
          });
        });
      },
      session(next) {
        currentSession.current = next;
        setStatus({ status: next.status, exitCode: next.exitCode });

        if (next.failure) setError(next.failure);
        updateInputAvailability();
      },
      state(next) {
        const becameReady = !ready && next === "connected";
        ready = next === "connected";
        updateInputAvailability();
        setConnection(next);

        if (becameReady) {
          setError(currentSession.current.failure);
          lastSize = "";
          resize();
        }
      },
      error(cause) {
        setError(userMessage(cause));
      },
    });

    reconnect.current = stream.reconnect;
    let inputQueue = Promise.resolve();
    const input = terminal.onData((data) => {
      if (!ready || currentSession.current.status !== "running") return;
      // Paste can exceed one protocol message. Preserve order without parallel IPC.
      inputQueue = inputQueue
        .then(async () => {
          for (let offset = 0; offset < data.length;) {
            if (!active || !ready || currentSession.current.status !== "running") return;
            let end = Math.min(offset + terminalInputLimit, data.length);
            const last = data.charCodeAt(end - 1);

            if (end < data.length && last >= 0xd800 && last <= 0xdbff) end--;
            await desktop.terminalCommand({
              type: "terminal-input",
              sessionId: session.id,
              data: data.slice(offset, end),
            });

            offset = end;
          }
        })
        .catch((cause) => {
          if (active) setError(userMessage(cause));
        });
    });

    return () => {
      active = false;
      mounted.current = false;
      syncInputAvailability.current = null;
      stream.dispose();
      input.dispose();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      cancelAnimationFrame(frame);

      for (const resolve of writes) resolve();
      writes.clear();
      terminal.dispose();
    };
  }, [session.id, keyboardHintId]);

  async function stop() {
    setStopping(true);
    setError(undefined);

    try {
      await desktop.terminalCommand({ type: "terminate-terminal", sessionId: session.id });
    } catch (cause) {
      if (mounted.current) setError(userMessage(cause));
    } finally {
      if (mounted.current) setStopping(false);
    }
  }

  return (
    <div data-session-id={session.id} data-execution-id={session.executionId} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-muted-foreground">
          {status.status === "running"
            ? "Running"
            : status.status === "interrupted"
              ? "Interrupted"
              : `Exited${status.exitCode === null ? "" : ` (exit code ${status.exitCode})`}`}
          {connection === "replaying" && " · Restoring terminal history…"}
          {connection === "disconnected" && " · Disconnected; shell status may have changed"}
          {connection === "error" && " · Terminal history unavailable"}
        </p>
        {status.status === "running" && (
          <Button
            type="button"
            variant="outline"
            disabled={stopping || connection !== "connected"}
            onClick={() => void stop()}
          >
            {stopping ? "Stopping terminal…" : "Stop terminal"}
          </Button>
        )}
        {status.status !== "running" && (
          <Button type="button" variant="outline" disabled={opening} onClick={onOpen}>
            {opening ? "Opening terminal…" : "Open new terminal"}
          </Button>
        )}
        {(connection === "error" || connection === "disconnected") && (
          <Button type="button" variant="outline" onClick={() => reconnect.current?.()}>
            Reconnect terminal
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div
        ref={host}
        className="h-96 min-h-64 min-w-0 overflow-hidden rounded-md border bg-background p-2 text-foreground"
      />
      <p id={keyboardHintId} className="text-xs text-muted-foreground">
        Press Shift+Escape to leave terminal input and focus its controls. Tab and Escape go to the
        shell.
      </p>
      <p className="text-xs text-muted-foreground">
        {status.status === "running"
          ? "Leaving this thread keeps the shell running. Stop terminal ends this shell and its processes."
          : "This shell has stopped. Its saved output remains available; opening a new terminal starts a new shell."}
      </p>
    </div>
  );
}
