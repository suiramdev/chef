import { connectTerminal, type TerminalConnection } from "@chef/client-runtime/terminal-stream";
import type { TerminalSession } from "@chef/domain";
import { terminalInputLimit } from "@chef/protocol";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";

import { desktop, userMessage } from "../../../shared/api";

export type TerminalViewState = {
  connection: TerminalConnection;
  status: Pick<TerminalSession, "status" | "exitCode">;
  error: string | undefined;
  restored: boolean;
  selected: boolean;
};

const keptTerminalLimit = 8;
const instances = new Map<string, TerminalInstance>();

// SAFETY: an xterm and its live stream outlive the view that shows them, so reopening a terminal reattaches its drawn screen at the same position instead of replaying the whole history; least recently shown detached terminals are disposed past the limit.
export function terminalInstance(session: TerminalSession): TerminalInstance {
  const key = `${session.id}:${session.executionId}`;
  const kept = instances.get(key);

  if (kept) return kept;

  for (const [otherKey, other] of instances)
    if (other.sessionId === session.id) {
      other.retired = true;

      if (!other.attached) {
        other.dispose();
        instances.delete(otherKey);
      }
    }

  const instance = new TerminalInstance(session, () => {
    if (instances.get(key) === instance) instances.delete(key);
  });

  instances.set(key, instance);

  return instance;
}

function touch(instance: TerminalInstance) {
  const key = `${instance.sessionId}:${instance.executionId}`;
  instances.delete(key);
  instances.set(key, instance);

  for (const [oldestKey, oldest] of instances) {
    if (instances.size <= keptTerminalLimit) break;
    if (oldest.attached) continue;
    oldest.dispose();
    instances.delete(oldestKey);
  }
}

export class TerminalInstance {
  readonly sessionId: string;
  readonly executionId: string;
  retired = false;
  enterAction: (() => void) | null = null;
  private readonly element = document.createElement("div");
  private readonly listeners = new Set<() => void>();
  private readonly cleanup: Array<() => void> = [];
  private state: TerminalViewState;
  private session: TerminalSession;
  private terminal: Terminal | undefined;
  private fit: FitAddon | undefined;
  private owner: object | undefined;
  private disposed = false;
  private ready = false;
  private replaying = true;
  private stale = false;
  private fresh = false;
  private held: string | undefined;
  private focusOnReady = false;
  private lastSize = "";
  private shownError: string | undefined;
  private reconnectStream: (() => void) | undefined;
  private reveal: (() => void) | undefined;
  private inputQueue = Promise.resolve();

  constructor(
    session: TerminalSession,
    private readonly forget: () => void,
  ) {
    this.sessionId = session.id;
    this.executionId = session.executionId;
    this.session = session;
    this.state = {
      connection: "replaying",
      status: { status: session.status, exitCode: session.exitCode },
      error: session.failure,
      restored: false,
      selected: false,
    };

    this.element.className = "h-full w-full bg-background text-foreground";
    this.element.style.opacity = "0";
  }

  get attached() {
    return this.owner !== undefined;
  }

  snapshot = (): TerminalViewState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  };

  // SAFETY: called from a layout effect, so the screen is sized and positioned before the next paint.
  attach(host: HTMLElement, describedBy: string): () => void {
    const owner = {};
    this.owner = owner;
    host.append(this.element);
    touch(this);

    if (this.terminal) {
      const { cols, rows } = this.terminal;
      this.terminal.textarea?.setAttribute("aria-describedby", describedBy);
      this.resize();

      // SAFETY: a detached renderer pauses, so output or a resize from meanwhile is drawn on its next frame; the screen stays transparent until then instead of showing stale rows.
      if (
        this.state.restored &&
        (this.stale || cols !== this.terminal.cols || rows !== this.terminal.rows)
      )
        this.hideUntilDrawn();
    } else {
      this.start(describedBy);
    }

    this.stale = false;

    return () => {
      if (this.owner !== owner) return;
      this.owner = undefined;
      this.element.remove();

      if (this.retired || this.disposed) {
        this.dispose();
        this.forget();
      } else {
        touch(this);
      }
    };
  }

  updateSession(session: TerminalSession) {
    if (this.session.status !== "running" && session.status === "running") return;
    this.session = session;
    this.updateInputAvailability();
    this.update(sessionState(session));
  }

  holdInput() {
    this.held ??= "";
    this.updateInputAvailability();
  }

  dropHeldInput() {
    if (this.held === undefined) return;
    this.held = undefined;
    this.updateInputAvailability();
  }

  takeHeldInput(): string {
    const held = this.held ?? "";
    this.dropHeldInput();

    return held;
  }

  startFresh(input: string) {
    if (this.terminal || this.session.status !== "running") return;
    this.fresh = true;
    this.sendInput(input);
  }

  focusWhenReady() {
    if (this.acceptsInput()) this.terminal?.focus();
    else this.focusOnReady = true;
  }

  selection(): string {
    return this.terminal?.getSelection() ?? "";
  }

  clearSelection() {
    this.terminal?.clearSelection();
  }

  reconnect() {
    this.reconnectStream?.();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();

    this.reveal?.();

    for (const release of this.cleanup.splice(0).reverse()) release();
    this.element.remove();
    this.terminal = undefined;
  }

  private update(next: Partial<TerminalViewState>) {
    const merged = { ...this.state, ...next };

    if (
      merged.connection === this.state.connection &&
      merged.status.status === this.state.status.status &&
      merged.status.exitCode === this.state.status.exitCode &&
      merged.error === this.state.error &&
      merged.restored === this.state.restored &&
      merged.selected === this.state.selected
    )
      return;

    this.state = merged;

    if (next.error && next.error !== this.shownError) {
      this.shownError = next.error;
      this.terminal?.write(`\r\n\x1b[31m[${next.error}]\x1b[0m\r\n`);
    }

    for (const listener of this.listeners) listener();
  }

  private acceptsInput(): boolean {
    return !this.disposed && (this.ready || this.fresh) && this.session.status === "running";
  }

  private updateInputAvailability() {
    const terminal = this.terminal;

    if (!terminal) return;
    terminal.options.disableStdin = !this.acceptsInput() && this.held === undefined;

    if (terminal.textarea) terminal.textarea.disabled = this.replaying && !this.fresh;
  }

  private sendInput(data: string) {
    this.inputQueue = this.inputQueue
      .then(async () => {
        for (let offset = 0; offset < data.length;) {
          if (!this.acceptsInput()) return;
          let end = Math.min(offset + terminalInputLimit, data.length);
          const last = data.charCodeAt(end - 1);

          if (end < data.length && last >= 0xd800 && last <= 0xdbff) end--;
          await desktop.terminalCommand({
            type: "terminal-input",
            sessionId: this.sessionId,
            data: data.slice(offset, end),
          });

          offset = end;
        }
      })
      .catch((cause) => {
        if (!this.disposed) this.update({ error: userMessage(cause) });
      });
  }

  private hideUntilDrawn() {
    const terminal = this.terminal;

    if (!terminal || this.reveal) return;
    this.element.style.opacity = "0";
    let frame = 0;
    const show = () => {
      this.reveal = undefined;
      rendered.dispose();
      cancelAnimationFrame(frame);
      this.element.style.opacity = "";
    };

    const rendered = terminal.onRender(show);
    // SAFETY: an unchanged screen never renders again, and a paused renderer resumes within two frames, so the screen is shown after three.
    const wait = (frames: number) => {
      frame = requestAnimationFrame(() => (frames > 1 ? wait(frames - 1) : show()));
    };

    wait(3);
    this.reveal = show;
  }

  private resize() {
    const terminal = this.terminal;
    const fit = this.fit;

    if (!terminal || !fit || this.element.clientWidth === 0 || this.element.clientHeight === 0)
      return;

    const dimensions = fit.proposeDimensions();

    if (!dimensions) return;
    const cols = Math.max(2, Math.min(500, dimensions.cols));
    const rows = Math.max(1, Math.min(300, dimensions.rows));

    if (terminal.cols !== cols || terminal.rows !== rows) terminal.resize(cols, rows);
    const size = `${cols}:${rows}`;

    if (!this.ready || this.session.status !== "running" || this.lastSize === size) return;
    this.lastSize = size;
    void desktop
      .terminalCommand({ type: "terminal-resize", sessionId: this.sessionId, cols, rows })
      .catch((cause) => {
        if (!this.disposed) {
          this.lastSize = "";
          this.update({ error: userMessage(cause) });
        }
      });
  }

  private start(describedBy: string) {
    const element = this.element;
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
    terminal.textarea?.setAttribute("aria-describedby", describedBy);
    this.terminal = terminal;
    this.fit = fit;
    this.cleanup.push(() => terminal.dispose());
    let streamSession = this.session;
    let streamConnection: TerminalConnection = "replaying";
    let notice = "";

    if (this.state.error) {
      this.shownError = this.state.error;
      terminal.write(`\r\n\x1b[31m[${this.state.error}]\x1b[0m\r\n`);
    }

    const writeNotice = () => {
      const text = terminalNotice(streamConnection, streamSession);

      if (!text || notice === text) return;
      notice = text;
      terminal.write(`\r\n\x1b[2m[${text}]\x1b[0m\r\n`);
    };

    this.updateInputAvailability();

    terminal.attachCustomKeyEventHandler((event) => {
      if (event.key === "Enter" && terminal.options.disableStdin && this.enterAction) {
        if (event.type === "keydown") {
          event.preventDefault();
          this.enterAction();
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

    this.cleanup.push(() => themeObserver.disconnect());

    let frame = 0;
    const resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => this.resize());
    });

    resizeObserver.observe(element);
    this.cleanup.push(() => {
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
    });

    this.resize();

    const written = terminal.onWriteParsed(() => {
      if (!this.attached) this.stale = true;
    });

    this.cleanup.push(() => written.dispose());

    const selection = terminal.onSelectionChange(() =>
      this.update({ selected: /\S/.test(terminal.getSelection()) }),
    );

    this.cleanup.push(() => selection.dispose());

    const writes = new Set<() => void>();
    const stream = connectTerminal(desktop, this.session, {
      write(data) {
        return new Promise<void>((resolve) => {
          writes.add(resolve);
          terminal.write(data, () => {
            writes.delete(resolve);
            resolve();
          });
        });
      },
      session: (next) => {
        streamSession = next;
        writeNotice();
        this.session = next;
        this.updateInputAvailability();
        this.update(sessionState(next));
      },
      state: (next) => {
        const becameReady = !this.ready && next === "connected";
        this.ready = next === "connected";
        this.replaying = next === "replaying";

        if (!this.replaying) this.fresh = false;
        streamConnection = next;

        if (this.replaying) notice = "";
        writeNotice();
        this.updateInputAvailability();

        const change: Partial<TerminalViewState> = { connection: next };

        if (!this.replaying && !this.state.restored) {
          change.restored = true;
          this.hideUntilDrawn();
        }

        if (becameReady) change.error = this.session.failure;
        this.update(change);

        if (becameReady) {
          this.lastSize = "";
          this.resize();

          if (this.focusOnReady && this.session.status === "running") {
            this.focusOnReady = false;
            terminal.focus();
          }
        }
      },
      error: (cause) => {
        this.update({ error: userMessage(cause) });
      },
    });

    this.reconnectStream = stream.reconnect;
    this.cleanup.push(() => {
      stream.dispose();

      for (const resolve of writes) resolve();
      writes.clear();
    });

    const input = terminal.onData((data) => {
      if (this.held !== undefined) this.held += data;
      else if (this.acceptsInput()) this.sendInput(data);
    });

    this.cleanup.push(() => input.dispose());
  }
}

function sessionState(session: TerminalSession): Partial<TerminalViewState> {
  const state: Partial<TerminalViewState> = {
    status: { status: session.status, exitCode: session.exitCode },
  };

  if (session.failure) state.error = session.failure;

  return state;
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
