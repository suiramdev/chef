export interface SnapshotFeedOptions<Snapshot> {
  read(): Promise<Snapshot>;
  publish(snapshot: Snapshot): void;
  interval: number;
}

// SAFETY: every state change used to read and broadcast its own full snapshot, so a burst of N changes cost N reads and N broadcasts whose size grows with history. Changes that arrive while a read is in flight, or within `interval` of the last one, share the next read; each caller still resolves only after a snapshot read after its change was published.
export class SnapshotFeed<Snapshot> {
  private waiting: PromiseWithResolvers<void> | undefined;
  private reading = false;
  private timer: NodeJS.Timeout | undefined;
  private startedAt = Number.NEGATIVE_INFINITY;
  private interval: number;

  constructor(private readonly options: SnapshotFeedOptions<Snapshot>) {
    this.interval = options.interval;
  }

  changed(): Promise<void> {
    if (this.waiting) return this.waiting.promise;

    const { promise } = (this.waiting = Promise.withResolvers<void>());

    // SAFETY: callers that don't await still must not turn a failed read into an unhandled rejection.
    promise.catch(() => undefined);
    this.schedule();

    return promise;
  }

  close(): void {
    this.interval = 0;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.schedule();
  }

  private schedule(): void {
    if (!this.waiting || this.reading || this.timer) return;

    const wait = this.startedAt + this.interval - performance.now();

    if (wait <= 0) return this.run();

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.run();
    }, wait);
  }

  private run(): void {
    const waiting = this.waiting;

    if (!waiting) return;

    this.waiting = undefined;
    this.reading = true;
    this.startedAt = performance.now();
    void this.options
      .read()
      .then((snapshot) => this.options.publish(snapshot))
      .then(waiting.resolve, waiting.reject)
      .finally(() => {
        this.reading = false;
        this.schedule();
      });
  }
}
