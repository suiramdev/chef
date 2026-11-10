import { Effect } from "effect";

import { attempt, runPromise } from "../shared/errors";
import { ThreadError } from "../threads/errors";

export interface GenerationRequestsConfig {
  readonly timeout: number;
  readonly messages: {
    readonly busy: string;
    readonly stopped: string;
    readonly timedOut: string;
    readonly failed: string;
  };
}

const shuttingDown = "The local service is shutting down.";

export class GenerationRequests {
  private readonly active = new Map<string, AbortController>();
  private closed = false;

  constructor(private readonly config: GenerationRequestsConfig) {}

  cancel(requestId: string): void {
    this.active.get(requestId)?.abort(new ThreadError(this.config.messages.stopped));
  }

  // SAFETY: a request already being handled may reach run() after close; it is refused, so no generation starts that shutdown would have to wait on.
  close(): void {
    this.closed = true;

    for (const controller of this.active.values()) controller.abort(new ThreadError(shuttingDown));
  }

  async run<A>(requestId: string, body: (signal: AbortSignal) => Promise<A>): Promise<A> {
    if (this.closed) throw new ThreadError(shuttingDown);
    if (this.active.has(requestId)) throw new ThreadError(this.config.messages.busy);

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ThreadError(this.config.messages.timedOut)),
      this.config.timeout,
    );

    this.active.set(requestId, controller);

    return runPromise(
      attempt(() => body(controller.signal)).pipe(
        Effect.catch((cause) =>
          Effect.fail(
            controller.signal.aborted && controller.signal.reason instanceof ThreadError
              ? controller.signal.reason
              : cause instanceof Error && cause.constructor === Error
                ? new ThreadError(cause.message || this.config.messages.failed)
                : cause,
          ),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            clearTimeout(timer);
            this.active.delete(requestId);
          }),
        ),
      ),
    );
  }
}
