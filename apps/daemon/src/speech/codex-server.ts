import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

import { Option, Schema } from "effect";

import { hasErrorCode } from "../shared/errors";
import { SpeechError } from "./errors";

const answerMs = 30_000;

const Message = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optional(Schema.Union([Schema.Int, Schema.String])),
    method: Schema.optional(Schema.String),
    params: Schema.optional(Schema.Unknown),
    result: Schema.optional(Schema.Unknown),
    error: Schema.optional(Schema.Struct({ message: Schema.String })),
  }),
);

const decodeMessage = Schema.decodeUnknownOption(Message);

const CodexNotification = Schema.Union([
  Schema.Struct({
    method: Schema.Literal("turn/started"),
    params: Schema.Struct({ turn: Schema.Struct({ id: Schema.String }) }),
  }),
  Schema.Struct({
    method: Schema.Literal("thread/realtime/sdp"),
    params: Schema.Struct({ sdp: Schema.String }),
  }),
  Schema.Struct({
    method: Schema.Literal("thread/realtime/error"),
    params: Schema.Struct({ message: Schema.String }),
  }),
  Schema.Struct({ method: Schema.Literal("thread/realtime/closed") }),
]);

export type CodexNotification = typeof CodexNotification.Type;

const decodeNotification = Schema.decodeUnknownOption(CodexNotification);

const NestedProblem = Schema.fromJsonString(
  Schema.Struct({ error: Schema.Struct({ message: Schema.String }) }),
);

const decodeNestedProblem = Schema.decodeUnknownOption(NestedProblem);

type Waiting = {
  readonly resolve: (result: typeof Message.Type.result) => void;
  readonly reject: (cause: Error) => void;
  readonly timer: NodeJS.Timeout;
};

export const codexProblem = (message: string): SpeechError =>
  new SpeechError(
    `Codex couldn't run the call: ${Option.match(decodeNestedProblem(message), {
      onNone: () => message,
      onSome: ({ error }) => error.message,
    }).slice(0, 300)}`,
  );

export class CodexServer {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly waiting = new Map<number | string, Waiting>();
  private lastId = 0;
  private stopped: SpeechError | null = null;

  constructor(
    command: string,
    directory: string,
    private readonly onNotification: (notification: CodexNotification) => void,
    private readonly onStop: () => void,
  ) {
    this.child = spawn(command, ["app-server"], {
      cwd: directory,
      stdio: "pipe",
      shell: process.platform === "win32",
      windowsHide: true,
    });

    this.child.on("error", (cause) =>
      this.stop(
        new SpeechError(
          hasErrorCode(cause, "ENOENT")
            ? "GPT Live needs the Codex command line tool. Install it, then sign in with ChatGPT."
            : "Codex couldn't start. Check that it's installed and up to date.",
        ),
      ),
    );

    this.child.on("exit", () =>
      this.stop(new SpeechError("Codex stopped. Check that it's installed and up to date.")),
    );

    this.child.stdin.on("error", () => undefined);
    this.child.stderr.resume();
    createInterface({ input: this.child.stdout }).on("line", (line) => this.receive(line));
  }

  request<Result>(
    method: string,
    params: Schema.JsonObject,
    result: Schema.Decoder<Result>,
  ): Promise<Result> {
    if (this.stopped) return Promise.reject(this.stopped);

    const id = ++this.lastId;
    const { promise, resolve, reject } = Promise.withResolvers<typeof Message.Type.result>();

    const timer = setTimeout(() => {
      this.waiting.delete(id);
      reject(new SpeechError("Codex didn't answer. Try again."));
    }, answerMs);

    this.waiting.set(id, { resolve, reject, timer });
    this.write({ id, method, params });

    return promise.then(Schema.decodeUnknownPromise(result));
  }

  notify(method: string): void {
    this.write({ method });
  }

  close(): void {
    this.stop(new SpeechError("The call ended."));
  }

  private write(message: Schema.JsonObject): void {
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private receive(line: string): void {
    if (this.stopped) return;

    const message = Option.getOrUndefined(decodeMessage(line));

    if (!message) return;
    const { id, method, result, error } = message;

    if (method !== undefined && id !== undefined)
      return this.write({ id, error: { code: -32601, message: "Not supported in a call." } });

    if (method !== undefined) {
      Option.map(decodeNotification(message), this.onNotification);

      return;
    }

    const waiting = id === undefined ? undefined : this.waiting.get(id);

    if (id === undefined || !waiting) return;
    clearTimeout(waiting.timer);
    this.waiting.delete(id);

    if (error) waiting.reject(codexProblem(error.message));
    else waiting.resolve(result);
  }

  private stop(reason: SpeechError): void {
    if (this.stopped) return;
    this.stopped = reason;
    this.child.stdin.end();
    this.child.kill();

    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(reason);
    }

    this.waiting.clear();
    this.onStop();
  }
}
