import type { TerminalConnection } from "@chef/client-runtime/terminal-stream";
import type { TerminalSession } from "@chef/domain";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { TerminalRegionView, TerminalScreenView } from "./MissionTerminalView";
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
    <TerminalRegionView
      region={region}
      retry={retry}
      waiting={!session}
      opening={opening}
      error={error}
      onRetry={start}
    >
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
    </TerminalRegionView>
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
    <TerminalScreenView
      sessionId={session.id}
      executionId={session.executionId}
      restored={restored}
      status={stopped || broken ? statusLabel(status, connection) : ""}
      error={error}
      host={host}
      keyboardHintId={keyboardHintId}
    />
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
