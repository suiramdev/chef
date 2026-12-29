import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

import type { DaemonSafeMode } from "@chef/domain";
import { Option, Schema } from "effect";
import { log } from "evlog";

const Unfinished = Schema.fromJsonString(
  Schema.Struct({ starts: Schema.Int, plugin: Schema.NullOr(Schema.String) }),
);

const decodeUnfinished = Schema.decodeUnknownOption(Unfinished);

const startsBeforeSafeMode = 2;
const steadyMs = 10_000;
const beatMs = 500;
const blockedMs = 8_000;
const notReadyMs = 30_000;

const watchdog = `
const { workerData: state } = require("node:worker_threads");
let seen = -1;
let still = 0;
let waited = 0;
setInterval(() => {
  const beat = Atomics.load(state, 0);
  still = beat === seen ? still + 1 : 0;
  seen = beat;
  waited = Atomics.load(state, 1) === 1 ? 0 : waited + 1;
  if (still * ${beatMs} >= ${blockedMs} || waited * ${beatMs} >= ${notReadyMs}) process.kill(process.pid, "SIGKILL");
}, ${beatMs});
`;

export class StartGuard {
  private readonly file: string;
  private unfinished: typeof Unfinished.Type;
  private ready = false;
  private readonly state = new Int32Array(new SharedArrayBuffer(8));
  private watching: { readonly worker: Worker; readonly beat: NodeJS.Timeout } | undefined;
  private steady: NodeJS.Timeout | undefined;

  constructor(directory: string) {
    this.file = join(directory, "plugin-starts.json");
    this.unfinished = this.read();
  }

  get tripped(): DaemonSafeMode | null {
    return this.unfinished.starts >= startsBeforeSafeMode
      ? { reason: "failed-start", plugin: this.unfinished.plugin }
      : null;
  }

  starting(plugin: string): void {
    clearTimeout(this.steady);
    this.steady = undefined;
    writeFileSync(this.file, JSON.stringify({ starts: this.unfinished.starts + 1, plugin }), {
      mode: 0o600,
    });

    this.watch();
  }

  loaded(): void {
    if (!this.watching || !this.ready) return;
    clearTimeout(this.steady);
    this.steady = setTimeout(() => this.finish(), steadyMs);
    this.steady.unref();
  }

  daemonReady(): void {
    this.ready = true;
    Atomics.store(this.state, 1, 1);
    this.loaded();
  }

  close(): void {
    if (this.watching) this.finish();
  }

  private finish(): void {
    clearTimeout(this.steady);
    this.steady = undefined;
    this.unfinished = { starts: 0, plugin: null };
    rmSync(this.file, { force: true });

    if (this.watching) {
      clearInterval(this.watching.beat);
      void this.watching.worker.terminate();
      this.watching = undefined;
    }
  }

  private watch(): void {
    if (this.watching) return;
    const beat = setInterval(() => Atomics.add(this.state, 0, 1), beatMs);
    const worker = new Worker(watchdog, { eval: true, workerData: this.state });

    beat.unref();
    worker.unref();
    worker.on("error", (cause) =>
      log.warn({ action: "plugin_watchdog_failed", error: cause.message }),
    );

    this.watching = { worker, beat };
  }

  private read(): typeof Unfinished.Type {
    return Option.liftThrowable(() => readFileSync(this.file, "utf8"))().pipe(
      Option.flatMap(decodeUnfinished),
      Option.getOrElse(() => ({ starts: 0, plugin: null })),
    );
  }
}
