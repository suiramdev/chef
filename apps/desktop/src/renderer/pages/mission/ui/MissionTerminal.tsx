import type { TerminalSession } from "@chef/domain";
import { terminalInputLimit } from "@chef/protocol";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useId, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { connectTerminal, type TerminalConnection } from "../model/terminal-stream";

import "@xterm/xterm/css/xterm.css";

export function MissionTerminal({
  session,
  opening,
  error,
  onOpen,
}: {
  session?: TerminalSession;
  opening: boolean;
  error?: string;
  onOpen(): void;
}) {
  const started = useRef(false);
  const region = useRef<HTMLElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const start = () => {
    started.current = true;
    onOpen();
  };

  useEffect(() => {
    if (!session && !started.current) start();
  });

  useEffect(() => {
    const focused = document.activeElement;

    if (
      error &&
      !opening &&
      (focused === document.body ||
        region.current?.parentElement?.closest("section")?.contains(focused))
    )
      retry.current?.focus();
  }, [error, opening]);

  return (
    <section
      ref={region}
      aria-label="Terminal"
      tabIndex={-1}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {!session && (
        <div className="flex min-h-0 flex-1 flex-col items-start gap-1 bg-background px-2 py-1 font-mono text-sm text-foreground">
          {opening && (
            <p role="status" className="sr-only">
              Opening terminal…
            </p>
          )}
          {!opening && error && (
            <>
              <p role="alert" className="text-destructive">
                {error}
              </p>
              <button
                ref={retry}
                type="button"
                onClick={start}
                className="text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                Press Enter to try again
              </button>
            </>
          )}
        </div>
      )}
      {session && (
        <TerminalView
          key={`${session.id}:${session.executionId}`}
          session={session}
          opening={opening}
          focusWhenReady={started.current}
          onOpen={start}
        />
      )}
    </section>
  );
}

function TerminalView({
  session,
  opening,
  focusWhenReady,
  onOpen,
}: {
  session: TerminalSession;
  opening: boolean;
  focusWhenReady: boolean;
  onOpen(): void;
}) {
  const keyboardHintId = useId();
  const host = useRef<HTMLDivElement>(null);
  const initialSession = useRef(session);
  const currentSession = useRef(session);
  const reconnect = useRef<(() => void) | null>(null);
  const view = useRef<Terminal | null>(null);
  const shownError = useRef<string | undefined>(undefined);
  const enterAction = useRef<(() => void) | null>(null);
  const syncInputAvailability = useRef<(() => void) | null>(null);
  const [connection, setConnection] = useState<TerminalConnection>("replaying");
  const [status, setStatus] = useState({ status: session.status, exitCode: session.exitCode });
  const [error, setError] = useState(session.failure);
  const focusOnReady = useRef(focusWhenReady);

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
    view.current = terminal;
    let replaying = true;
    let streamSession = initialSession.current;
    let streamConnection: TerminalConnection = "replaying";
    let notice = "";

    const writeNotice = () => {
      const text = terminalNotice(streamConnection, streamSession);

      if (!text || notice === text) return;
      notice = text;
      terminal.write(`\r\n\x1b[2m[${text}]\x1b[0m\r\n`);
    };

    const updateInputAvailability = () => {
      terminal.options.disableStdin = !ready || currentSession.current.status !== "running";

      if (terminal.textarea) terminal.textarea.disabled = replaying;
    };

    syncInputAvailability.current = updateInputAvailability;
    updateInputAvailability();

    terminal.attachCustomKeyEventHandler((event) => {
      if (event.key === "Enter" && terminal.options.disableStdin && enterAction.current) {
        if (event.type === "keydown") {
          event.preventDefault();
          enterAction.current();
        }

        return false;
      }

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
        streamSession = next;
        writeNotice();
        currentSession.current = next;
        setStatus({ status: next.status, exitCode: next.exitCode });

        if (next.failure) setError(next.failure);
        updateInputAvailability();
      },
      state(next) {
        const becameReady = !ready && next === "connected";
        ready = next === "connected";
        replaying = next === "replaying";
        streamConnection = next;

        if (replaying) notice = "";
        writeNotice();
        updateInputAvailability();
        setConnection(next);

        if (becameReady) {
          setError(currentSession.current.failure);
          lastSize = "";
          resize();

          if (focusOnReady.current && currentSession.current.status === "running") {
            focusOnReady.current = false;
            terminal.focus();
          }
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
      syncInputAvailability.current = null;
      stream.dispose();
      input.dispose();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      cancelAnimationFrame(frame);

      for (const resolve of writes) resolve();
      writes.clear();
      view.current = null;
      terminal.dispose();
    };
  }, [session.id, keyboardHintId]);

  const stopped = status.status !== "running";
  const broken = connection === "error" || connection === "disconnected";

  useEffect(() => {
    enterAction.current = broken
      ? () => reconnect.current?.()
      : stopped && !opening
        ? onOpen
        : null;
  });

  useEffect(() => {
    const terminal = view.current;

    if (!terminal || !error || shownError.current === error) return;
    shownError.current = error;
    terminal.write(`\r\n\x1b[31m[${error}]\x1b[0m\r\n`);
  }, [error]);

  return (
    <div
      data-session-id={session.id}
      data-execution-id={session.executionId}
      className="flex min-h-0 flex-1 flex-col"
    >
      <p role="status" className="sr-only">
        {stopped || broken ? statusLabel(status, connection) : ""}
      </p>
      {error && (
        <p role="alert" className="sr-only">
          {error}
        </p>
      )}
      <div
        ref={host}
        className="min-h-32 min-w-0 flex-1 overflow-hidden bg-background px-2 py-1 text-foreground"
      />
      <p id={keyboardHintId} className="sr-only">
        Press Shift+Escape to leave terminal input. Tab and Escape go to the shell.
      </p>
    </div>
  );
}

function terminalNotice(connection: TerminalConnection, session: TerminalSession): string {
  const reconnect = "Press Enter to reconnect.";
  const restart = "Press Enter to start a new shell.";

  if (connection === "disconnected") return `Disconnected from the shell. ${reconnect}`;
  if (connection === "error") return `Couldn't restore the terminal history. ${reconnect}`;
  if (connection !== "connected" || session.status === "running") return "";
  if (session.status === "interrupted") return `Shell stopped. ${restart}`;

  const code = session.exitCode === null ? "" : ` with code ${session.exitCode}`;

  return `Process exited${code}. ${restart}`;
}

function statusLabel(
  { status, exitCode }: Pick<TerminalSession, "status" | "exitCode">,
  connection: TerminalConnection,
): string {
  const code = exitCode === null ? "" : ` (exit code ${exitCode})`;
  const shell = { running: "Running", interrupted: "Interrupted", exited: `Exited${code}` }[status];

  if (connection === "disconnected")
    return `${shell} · Disconnected; shell status may have changed`;

  if (connection === "error") return `${shell} · Terminal history unavailable`;

  return shell;
}
