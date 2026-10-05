import type { TerminalEvent, TerminalSession } from "@chef/domain";

import { desktop } from "../../../shared/api";

export type TerminalConnection = "replaying" | "connected" | "disconnected" | "error";

// The durable log is the overflow buffer. Neither replay nor live traffic retains
// more than one page here, even while xterm is slower than the shell.
const livePageSize = 256;

export function connectTerminal(
  initialSession: TerminalSession,
  consumer: {
    write(data: string): Promise<void>;
    session(session: TerminalSession): void;
    state(state: TerminalConnection): void;
    error(cause: unknown): void;
  },
): { dispose(): void; reconnect(): void } {
  let session = initialSession;
  let cursor = 0;
  let highestSeen = 0;
  let disposed = false;
  let online = true;
  let faulted = false;
  let pumping = false;
  let replayRequested = true;
  let connectionVersion = 0;
  const live = new Map<number, TerminalEvent>();

  async function display(event: TerminalEvent): Promise<void> {
    if (disposed || event.sequence <= cursor) return;
    if (
      event.sessionId !== session.id ||
      event.executionId !== session.executionId ||
      event.sequence !== cursor + 1
    ) {
      throw new Error("Terminal history is out of order. Reconnect to resume it.");
    }

    if (event.type === "data") await consumer.write(event.data);
    if (disposed) return;
    cursor = event.sequence;
    live.delete(cursor);

    if (event.type === "exit") {
      session = { ...session, status: event.status, exitCode: event.exitCode };
      consumer.session(session);
    }
  }

  async function pump(): Promise<void> {
    if (disposed || pumping || !online || faulted) return;
    pumping = true;
    const version = connectionVersion;

    try {
      while (!disposed && online && version === connectionVersion) {
        if (replayRequested || (highestSeen > cursor && !live.has(cursor + 1))) {
          replayRequested = false;
          consumer.state("replaying");
          let through: number | undefined;

          do {
            const replay = await desktop.attachTerminal({
              type: "attach-terminal",
              sessionId: session.id,
              after: cursor,
              through,
            });

            if (disposed || !online || version !== connectionVersion) return;
            if (
              replay.session.id !== session.id ||
              replay.session.executionId !== session.executionId ||
              (through !== undefined && replay.watermark !== through)
            ) {
              throw new Error("The local service returned a different terminal history.");
            }

            session = replay.session;
            consumer.session(session);
            through = replay.watermark;
            const previous = cursor;

            for (const event of replay.events) await display(event);
            if (disposed) return;
            if (cursor !== replay.cursor || (cursor < through && cursor === previous)) {
              throw new Error("Terminal history could not be resumed. Reconnect to try again.");
            }

            for (const sequence of live.keys()) {
              if (sequence <= cursor) live.delete(sequence);
            }
          } while (cursor < through && online && version === connectionVersion);

          continue;
        }

        const event = live.get(cursor + 1);

        if (!event) break;
        await display(event);
      }

      if (!disposed && online && version === connectionVersion) consumer.state("connected");
    } catch (cause) {
      if (!disposed && online && version === connectionVersion) {
        faulted = true;
        consumer.state("error");
        consumer.error(cause);
      }
    } finally {
      pumping = false;

      if (!disposed && online && replayRequested) void pump();
    }
  }

  // Install both listeners before asking for the first watermark. Events that
  // overlap a replay page are discarded only after that page reaches xterm.
  const unsubscribeEvents = desktop.onTerminalEvent((event) => {
    if (
      disposed ||
      event.sessionId !== session.id ||
      event.executionId !== session.executionId ||
      event.sequence <= cursor
    )
      return;

    highestSeen = Math.max(highestSeen, event.sequence);

    if (live.size < livePageSize) live.set(event.sequence, event);
    void pump();
  });

  const unsubscribeConnection = desktop.onConnectionChange(({ connected }) => {
    online = connected;
    connectionVersion++;

    if (connected) {
      faulted = false;
      replayRequested = true;
      void pump();
    } else {
      consumer.state("disconnected");
    }
  });

  void pump();

  return {
    reconnect() {
      faulted = false;
      online = true;
      replayRequested = true;
      void pump();
    },
    dispose() {
      disposed = true;
      live.clear();
      unsubscribeEvents();
      unsubscribeConnection();
    },
  };
}
