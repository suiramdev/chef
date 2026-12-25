import { threadKeepAwake, threadKeepAwakeOnBattery, type ThreadSettings } from "@chef/domain";

export interface SystemSleep {
  unavailable(): Promise<string | undefined>;
  pluggedIn(): Promise<boolean>;
  prevent(ended: (cause: unknown) => void): () => void;
}

export interface KeepAwakeOptions {
  readonly system: SystemSleep;
  readonly settings: () => Promise<ThreadSettings>;
  readonly working: () => boolean;
  readonly reportError: (cause: unknown) => void;
  readonly intervalMs?: number;
}

export class KeepAwake {
  unavailable: string | undefined;
  private closed = false;
  private allowSleep: (() => void) | undefined;
  private timer: NodeJS.Timeout | undefined;
  private applying: Promise<void> | undefined;
  private queued: Promise<void> | undefined;

  constructor(private readonly options: KeepAwakeOptions) {}

  async open(): Promise<void> {
    this.unavailable = await this.options.system.unavailable();
  }

  refresh(): Promise<void> {
    if (!this.applying) return this.run();

    return (this.queued ??= this.applying.then(() => {
      this.queued = undefined;

      return this.run();
    }));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.release();
  }

  private run(): Promise<void> {
    return (this.applying = this.apply()
      .catch((cause: unknown) => {
        this.release();
        this.options.reportError(cause);
      })
      .finally(() => {
        this.applying = undefined;
      }));
  }

  private async apply(): Promise<void> {
    clearTimeout(this.timer);

    const settings = await this.options.settings();
    const wanted = () =>
      !this.closed &&
      this.unavailable === undefined &&
      threadKeepAwake(settings) &&
      this.options.working();

    if (!wanted()) return this.release();

    this.timer = setTimeout(() => void this.refresh(), this.options.intervalMs ?? 30_000);
    this.timer.unref();

    const powered = threadKeepAwakeOnBattery(settings) || (await this.options.system.pluggedIn());

    if (!powered || !wanted()) return this.release();

    this.allowSleep ??= this.prevent();
  }

  private prevent(): () => void {
    const allowSleep = this.options.system.prevent((cause) => {
      if (this.allowSleep !== allowSleep) return;

      this.allowSleep = undefined;
      this.options.reportError(cause);
    });

    return allowSleep;
  }

  private release(): void {
    const allowSleep = this.allowSleep;

    this.allowSleep = undefined;
    allowSleep?.();
  }
}
