import type { TerminalConnection } from "@chef/client-runtime/terminal-stream";
import type { TerminalSession } from "@chef/domain";
import { LoadingText } from "@chef/ui/components/spinner";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { terminalInstance, type TerminalInstance } from "./terminal-instance";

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
  const replaced = useRef<TerminalInstance | null>(null);
  const region = useRef<HTMLElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const start = () => {
    started.current = true;
    onOpen();
  };

  const restart = (stopped: TerminalInstance) => {
    replaced.current = stopped;
    stopped.holdInput();
    start();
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
          fresh={started.current}
          takeHeldInput={() => replaced.current?.takeHeldInput() ?? ""}
          onRestart={restart}
        />
      )}
    </section>
  );
}

function TerminalView({
  session,
  opening,
  fresh,
  takeHeldInput,
  onRestart,
}: {
  session: TerminalSession;
  opening: boolean;
  fresh: boolean;
  takeHeldInput(): string;
  onRestart(stopped: TerminalInstance): void;
}) {
  const keyboardHintId = useId();
  const host = useRef<HTMLDivElement>(null);
  const latestSession = useRef(session);
  const takeOver = useRef(fresh ? takeHeldInput : null);
  const [instance, setInstance] = useState(() => terminalInstance(session));
  const { connection, status, error, restored } = useSyncExternalStore(
    instance.subscribe,
    instance.snapshot,
  );

  latestSession.current = session;

  // SAFETY: also runs when a hidden Activity shows the terminal again; a kept terminal disposed meanwhile is replaced by one that replays its history.
  useLayoutEffect(() => {
    const element = host.current;
    const current = terminalInstance(latestSession.current);

    if (current !== instance) {
      setInstance(current);

      return;
    }

    if (!element) return;
    const held = takeOver.current?.();

    if (held !== undefined) instance.startFresh(held);
    const detach = instance.attach(element, keyboardHintId);

    if (held !== undefined) {
      takeOver.current = null;
      instance.focusWhenReady();
    }

    return detach;
  }, [instance, keyboardHintId]);

  useEffect(() => {
    instance.updateSession(session);
  }, [instance, session]);

  const stopped = status.status !== "running";
  const broken = connection === "error" || connection === "disconnected";

  useEffect(() => {
    instance.enterAction = broken
      ? () => instance.reconnect()
      : stopped && !opening
        ? () => onRestart(instance)
        : null;
  });

  useEffect(() => {
    if (!opening) instance.dropHeldInput();
  }, [instance, opening]);

  return (
    <div
      data-session-id={session.id}
      data-execution-id={session.executionId}
      aria-busy={!restored}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <p role="status" className="sr-only">
        {!restored
          ? "Restoring terminal history…"
          : stopped || broken
            ? statusLabel(status, connection)
            : ""}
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
      {!restored && (
        <p
          aria-hidden="true"
          className="pointer-events-none absolute top-1 left-2 font-mono text-sm transition-opacity delay-300 duration-150 starting:opacity-0 motion-reduce:transition-none"
        >
          <LoadingText>Restoring terminal…</LoadingText>
        </p>
      )}
      <p id={keyboardHintId} className="sr-only">
        Press Shift+Escape to leave terminal input. Tab and Escape go to the shell.
      </p>
    </div>
  );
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
