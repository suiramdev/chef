import { PluginError } from "./errors";

export interface Work {
  readonly inChef: <Value>(work: Promise<Value>) => Promise<Value>;
}

type Stop = () => void;

export class RunningWork {
  private readonly stops = new Set<Stop>();
  private idle = Promise.withResolvers<void>();
  private closing = false;

  constructor() {
    this.idle.resolve();
  }

  begin(): {
    readonly work: Work;
    readonly until: <Value>(result: Promise<Value>) => Promise<Value>;
  } {
    const stopped = Promise.withResolvers<never>();
    let chefSteps = 0;

    stopped.promise.catch(() => undefined);

    const stop = () => {
      if (chefSteps === 0) stopped.reject(new PluginError("The local service is shutting down."));
    };

    const inChef = async <Value>(work: Promise<Value>): Promise<Value> => {
      chefSteps += 1;

      try {
        return await work;
      } finally {
        chefSteps -= 1;

        if (this.closing) stop();
      }
    };

    const until = async <Value>(result: Promise<Value>): Promise<Value> => {
      if (this.stops.size === 0) this.idle = Promise.withResolvers<void>();
      this.stops.add(stop);

      if (this.closing) stop();

      try {
        return await Promise.race([result, stopped.promise]);
      } finally {
        this.stops.delete(stop);

        if (this.stops.size === 0) this.idle.resolve();
      }
    };

    return { work: { inChef }, until };
  }

  finished(): Promise<void> {
    return this.idle.promise;
  }

  close(): void {
    this.closing = true;

    for (const stop of this.stops) stop();
  }
}
