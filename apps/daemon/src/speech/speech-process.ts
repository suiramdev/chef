import { fork, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";
import { log } from "evlog";

import { SpeechError } from "./errors";
import { WorkerReply, type WorkerTask } from "./worker-messages";

type Waiting = {
  readonly resolve: (result: (typeof WorkerReply.Type)["result"]) => void;
  readonly reject: (cause: Error) => void;
};

const idleMs = 15 * 60_000;

export class SpeechProcess {
  private child: ChildProcess | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private lastId = 0;
  private idle: NodeJS.Timeout | undefined;

  constructor(
    private readonly directory: string,
    private readonly script = fileURLToPath(new URL("./speech-worker.js", import.meta.url)),
  ) {}

  run(task: WorkerTask): Promise<(typeof WorkerReply.Type)["result"]> {
    const child = this.child ?? this.start();
    const id = ++this.lastId;
    const { promise, resolve, reject } =
      Promise.withResolvers<(typeof WorkerReply.Type)["result"]>();

    clearTimeout(this.idle);
    this.waiting.set(id, { resolve, reject });
    child.send({ id, task }, (cause) => {
      if (cause) this.settle(id, { problem: cause.message });
    });

    return promise;
  }

  close(): void {
    clearTimeout(this.idle);
    this.child?.kill();
  }

  private start(): ChildProcess {
    const child = fork(this.script, [this.directory], {
      serialization: "advanced",
      execArgv: [],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });

    this.child = child;
    child.on("message", (message) => {
      const { id, ...reply } = Schema.decodeUnknownSync(WorkerReply)(message);

      this.settle(id, reply);
    });

    const ended = (reason: string) => {
      if (this.child !== child) return;
      this.child = null;

      for (const id of this.waiting.keys()) this.settle(id, { problem: reason });
    };

    child.on("error", (cause) => ended(cause.message));
    child.on("exit", (code, signal) => ended(`The speech process stopped (${signal ?? code}).`));

    return child;
  }

  private settle(id: number, reply: Omit<typeof WorkerReply.Type, "id">): void {
    const waiting = this.waiting.get(id);

    if (!waiting) return;
    this.waiting.delete(id);

    if (reply.problem === undefined) waiting.resolve(reply.result);
    else {
      log.warn({
        action: "speech_failed",
        process: path.basename(this.script),
        reason: reply.problem,
      });

      waiting.reject(
        new SpeechError(
          "Voice couldn't run on this computer. Try again, or use a speech server in Settings › Voice.",
        ),
      );
    }

    if (this.waiting.size === 0 && this.child) {
      this.idle = setTimeout(() => this.close(), idleMs);
      this.idle.unref();
    }
  }
}
