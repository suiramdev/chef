import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconPlusSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusSmall";
import { IconStop } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconStop";
import type { TerminalSession } from "@chef/domain";
import { terminalInputLimit } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import { Empty, EmptyContent, EmptyMedia } from "@chef/ui/components/empty";
import { Kbd, KbdGroup } from "@chef/ui/components/kbd";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { FitAddon } from "@xterm/addon-fit";
import { type ITheme, Terminal } from "@xterm/xterm";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { connectTerminal, type TerminalConnection } from "../model/terminal-stream";
import { TerminalCloseDialog } from "./TerminalCloseDialog";

import "@xterm/xterm/css/xterm.css";

const terminalFont =
  'ui-monospace, "SF Mono", SFMono-Regular, Menlo, "JetBrains Mono", "Cascadia Code", Consolas, "Liberation Mono", monospace';

const ansiColors = {
  light: {
    black: "#171717",
    red: "#b91c1c",
    green: "#047857",
    yellow: "#a16207",
    blue: "#1d4ed8",
    magenta: "#a21caf",
    cyan: "#0e7490",
    white: "#737373",
    brightBlack: "#525252",
    brightRed: "#dc2626",
    brightGreen: "#059669",
    brightYellow: "#ca8a04",
    brightBlue: "#2563eb",
    brightMagenta: "#c026d3",
    brightCyan: "#0891b2",
    brightWhite: "#a3a3a3",
  },
  dark: {
    black: "#262626",
    red: "#f87171",
    green: "#34d399",
    yellow: "#fbbf24",
    blue: "#60a5fa",
    magenta: "#e879f9",
    cyan: "#22d3ee",
    white: "#d4d4d4",
    brightBlack: "#737373",
    brightRed: "#fca5a5",
    brightGreen: "#6ee7b7",
    brightYellow: "#fcd34d",
    brightBlue: "#93c5fd",
    brightMagenta: "#f0abfc",
    brightCyan: "#67e8f9",
    brightWhite: "#fafafa",
  },
} satisfies Record<"light" | "dark", ITheme>;

export function ThreadTerminal({
  session,
  opening,
  onOpen,
}: {
  session?: TerminalSession;
  opening: boolean;
  onOpen(): void;
}) {
  return (
    <section aria-label="Terminal" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!session && (
        <Empty>
          <EmptyMedia variant="icon">
            <IconConsole aria-hidden="true" />
          </EmptyMedia>
          <EmptyContent>
            <Button
              type="button"
              variant="outline"
              aria-busy={opening}
              disabled={opening}
              onClick={onOpen}
            >
              {opening && <Spinner aria-hidden="true" />}
              {opening ? "Opening terminal…" : "Open terminal"}
            </Button>
          </EmptyContent>
        </Empty>
      )}
      {session && (
        <TerminalView
          key={`${session.id}:${session.executionId}`}
          session={session}
          opening={opening}
          onOpen={onOpen}
        />
      )}
    </section>
  );
}

function TerminalView({
  session,
  opening,
  onOpen,
}: {
  session: TerminalSession;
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
  const [confirmingStop, setConfirmingStop] = useState(false);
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
      fontFamily: terminalFont,
      lineHeight: 1.2,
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

    const palette = document.createElement("canvas").getContext("2d", {
      willReadFrequently: true,
    });

    const theme = () => {
      terminal.options.theme = terminalTheme(element, palette);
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

    try {
      await desktop.terminalCommand({ type: "terminate-terminal", sessionId: session.id });

      if (mounted.current) {
        setError(undefined);
        setConfirmingStop(false);
      }
    } finally {
      if (mounted.current) setStopping(false);
    }
  }

  const running = status.status === "running";
  const statusLabel = running
    ? "Running"
    : status.status === "interrupted"
      ? "Interrupted"
      : status.exitCode === null
        ? "Exited"
        : `Exited (code ${status.exitCode})`;

  const connectionLabel = {
    replaying: "Restoring…",
    connected: undefined,
    disconnected: "Disconnected",
    error: "History unavailable",
  }[connection];

  const statusTone = running
    ? "bg-diff-added-foreground"
    : status.status === "interrupted"
      ? "bg-diff-modified-foreground"
      : status.exitCode === null || status.exitCode === 0
        ? "bg-muted-foreground"
        : "bg-destructive";

  return (
    <div
      data-session-id={session.id}
      data-execution-id={session.executionId}
      className="group/terminal flex min-h-0 flex-1 flex-col gap-2"
    >
      <div className="flex min-h-7 min-w-0 items-center gap-2 ps-3 pe-1 pt-1">
        <p role="status" className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${statusTone}`} />
          <span className="truncate">
            {statusLabel}
            {connectionLabel && ` · ${connectionLabel}`}
          </span>
        </p>
        <span id={keyboardHintId} className="sr-only">
          Press Shift+Escape to leave terminal input and focus its controls. Tab and Escape go to
          the shell.
        </span>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="hidden items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground group-has-[textarea:focus]/terminal:inline-flex"
          >
            <KbdGroup>
              <Kbd>Shift</Kbd>
              <Kbd>Esc</Kbd>
            </KbdGroup>
            to leave
          </span>
          <div className="flex items-center gap-0.5">
            {running && (
              <ToolbarAction
                label="Stop terminal"
                busy={stopping}
                disabled={stopping || connection !== "connected"}
                onClick={() => setConfirmingStop(true)}
              >
                <IconStop aria-hidden="true" />
              </ToolbarAction>
            )}
            {!running && (
              <ToolbarAction
                label="Open new terminal"
                tooltip={opening ? "Opening terminal…" : undefined}
                busy={opening}
                disabled={opening}
                onClick={onOpen}
              >
                {opening ? <Spinner aria-hidden="true" /> : <IconPlusSmall aria-hidden="true" />}
              </ToolbarAction>
            )}
            {(connection === "error" || connection === "disconnected") && (
              <ToolbarAction label="Reconnect terminal" onClick={() => reconnect.current?.()}>
                <IconArrowRotateClockwise aria-hidden="true" />
              </ToolbarAction>
            )}
          </div>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex min-h-32 min-w-0 flex-1 flex-col overflow-hidden rounded-md bg-background py-1.5 ps-2 focus-within:ring-2 focus-within:ring-ring/50">
        <div ref={host} className="min-h-0 min-w-0 flex-1" />
      </div>
      <TerminalCloseDialog
        open={confirmingStop && running}
        onOpenChange={setConfirmingStop}
        onStop={stop}
        stopping={stopping}
      />
    </div>
  );
}

function ToolbarAction({
  label,
  tooltip = label,
  busy = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  tooltip?: string;
  busy?: boolean;
  disabled?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            aria-busy={busy}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

function terminalTheme(element: HTMLElement, palette: CanvasRenderingContext2D | null): ITheme {
  const tokens = getComputedStyle(element);
  const token = (name: string, alpha = 1) => {
    const value = tokens.getPropertyValue(name).trim();

    if (!palette || !value) return undefined;
    palette.globalCompositeOperation = "copy";
    palette.globalAlpha = alpha;
    palette.fillStyle = "#000";
    palette.fillStyle = value;
    palette.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 255] = palette.getImageData(0, 0, 1, 1).data;

    return a === 255
      ? `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`
      : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
  };

  const background = token("--background");
  const foreground = token("--foreground");

  return {
    ...ansiColors[element.closest(".dark") ? "dark" : "light"],
    background,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    selectionBackground: token("--muted-foreground", 0.3),
    selectionInactiveBackground: token("--muted-foreground", 0.18),
    scrollbarSliderBackground: token("--muted-foreground", 0.2),
    scrollbarSliderHoverBackground: token("--muted-foreground", 0.35),
    scrollbarSliderActiveBackground: token("--muted-foreground", 0.45),
  };
}
