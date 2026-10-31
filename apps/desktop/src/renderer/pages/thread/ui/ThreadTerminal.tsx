import type { TerminalSession } from "@chef/domain";
import { terminalInputLimit } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useId, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { connectTerminal, type TerminalConnection } from "../model/terminal-stream";

import "@xterm/xterm/css/xterm.css";

export function ThreadTerminal({
  session,
  opening,
  onOpen,
}: {
  session?: TerminalSession;
  opening: boolean;
  onOpen(): void;
}) {
  const started = useRef(false);
  const start = () => {
    started.current = true;
    onOpen();
  };

  useEffect(() => {
    if (!session && !started.current) start();
  });

  return (
    <section aria-label="Terminal" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!session &&
        (opening ? (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            Opening terminal…
          </p>
        ) : (
          <div className="p-3">
            <Button type="button" variant="outline" onClick={start}>
              Open terminal
            </Button>
          </div>
        ))}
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
      terminal.dispose();
    };
  }, [session.id, keyboardHintId]);

  const stopped = status.status !== "running";
  const broken = connection === "error" || connection === "disconnected";

  return (
    <div
      data-session-id={session.id}
      data-execution-id={session.executionId}
      className="flex min-h-0 flex-1 flex-col"
    >
      {(stopped || broken || error) && (
        <div className="flex flex-col gap-2 border-b p-3">
          {(stopped || broken) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-sm text-muted-foreground">
                {status.status === "running"
                  ? "Running"
                  : status.status === "interrupted"
                    ? "Interrupted"
                    : `Exited${status.exitCode === null ? "" : ` (exit code ${status.exitCode})`}`}
                {connection === "disconnected" && " · Disconnected; shell status may have changed"}
                {connection === "error" && " · Terminal history unavailable"}
              </p>
              {stopped && (
                <Button type="button" variant="outline" disabled={opening} onClick={onOpen}>
                  {opening ? "Opening terminal…" : "Open new terminal"}
                </Button>
              )}
              {broken && (
                <Button type="button" variant="outline" onClick={() => reconnect.current?.()}>
                  Reconnect terminal
                </Button>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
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
