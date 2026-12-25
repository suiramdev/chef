import type { TerminalEvent, TerminalSession } from "@chef/domain";
import type { TerminalCommand, TerminalReplay } from "@chef/protocol";

export type TerminalSource = {
  attachTerminal(
    command: Extract<TerminalCommand, { type: "attach-terminal" }>,
  ): Promise<TerminalReplay>;
  onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
  onConnectionChange(
    listener: (change: { connected: boolean }) => void,
    sessionId: string,
  ): () => void;
};

export type TerminalConnection = "replaying" | "connected" | "disconnected" | "error";

const livePageSize = 256;
// SAFETY: xterm parses one write in a single task, so a batch stays small enough to keep the page responsive.
const writeLimit = 65_536;

export function connectTerminal(
  source: TerminalSource,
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

  // SAFETY: consecutive output is written to the terminal in one call; awaiting each event separately makes a long history replay take seconds.
  async function display(events: ReadonlyArray<TerminalEvent>): Promise<void> {
    let through = cursor;
    let data = "";

    const write = async () => {
      if (data) await consumer.write(data);
      data = "";

      if (disposed) return;
      for (let sequence = cursor + 1; sequence <= through; sequence++) live.delete(sequence);
      cursor = through;
    };

    for (const event of events) {
      if (disposed) return;
      if (event.sequence <= through) continue;
      if (
        event.sessionId !== session.id ||
        event.executionId !== session.executionId ||
        event.sequence !== through + 1
      ) {
        await write();

        throw new Error("Terminal history is out of order. Reconnect to resume it.");
      }

      through = event.sequence;

      if (event.type === "data") {
        data += event.data;

        if (data.length >= writeLimit) await write();

        continue;
      }

      await write();

      if (disposed) return;
      session = { ...session, status: event.status, exitCode: event.exitCode };
      consumer.session(session);
    }

    await write();
  }

  function buffered(): TerminalEvent[] {
    const events: TerminalEvent[] = [];

    for (let event = live.get(cursor + 1); event; event = live.get(event.sequence + 1))
      events.push(event);

    return events;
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
            const replay = await source.attachTerminal({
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

            await display(replay.events);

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

        const events = buffered();

        if (events.length === 0) break;
        await display(events);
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

  const unsubscribeEvents = source.onTerminalEvent((event) => {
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

  const unsubscribeConnection = source.onConnectionChange(({ connected }) => {
    online = connected;
    connectionVersion++;

    if (connected) {
      faulted = false;
      replayRequested = true;
      void pump();
    } else {
      consumer.state("disconnected");
    }
  }, session.id);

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
