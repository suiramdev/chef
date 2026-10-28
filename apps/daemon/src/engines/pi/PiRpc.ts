import {
  Cause,
  Deferred,
  type Duration,
  Effect,
  Option,
  Queue,
  Schema,
  type Scope,
  Stream,
} from "effect";

import { EngineProtocolError } from "../Engine";
import { EngineCrashed, jsonLines, makeEngineProcessGroup } from "../EngineProcess";
import { PiRecord, type PiReply } from "./PiMessages";

export interface PiImage {
  readonly type: "image";
  readonly data: string;
  readonly mimeType: string;
}

export type PiCommand =
  | {
      readonly type: "prompt" | "steer" | "follow_up";
      readonly message: string;
      readonly images?: ReadonlyArray<PiImage>;
    }
  | { readonly type: "abort" | "get_state" | "get_session_stats" | "get_available_models" }
  | { readonly type: "switch_session"; readonly sessionPath: string }
  | { readonly type: "set_model"; readonly provider: string; readonly modelId: string }
  | { readonly type: "set_thinking_level"; readonly level: string };

export type PiResponse =
  | { readonly success: true; readonly data: unknown }
  | { readonly success: false; readonly error: string };

export type PiConnectionLost = EngineCrashed | EngineProtocolError;

export interface PiConnectOptions {
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly requestTimeout?: Duration.Input;
}

export interface PiConnection {
  readonly request: (command: PiCommand) => Effect.Effect<PiResponse, PiConnectionLost>;
  readonly send: (record: PiCommand | PiReply) => Effect.Effect<void>;
  readonly records: Stream.Stream<PiRecord>;
  readonly lost: Effect.Effect<PiConnectionLost>;
  readonly terminate: Effect.Effect<void, unknown>;
}

const Response = Schema.Struct({
  id: Schema.optional(Schema.String),
  success: Schema.Boolean,
  data: Schema.optional(Schema.Unknown),
  error: Schema.optional(Schema.String),
});

const decodeResponse = Schema.decodeUnknownOption(Response);

// SAFETY: a hung Pi would otherwise hold a request, and the Stop waiting on it, until the process dies.
const requestTimeout: Duration.Input = "30 seconds";

export const connectPi = (
  options: PiConnectOptions,
): Effect.Effect<PiConnection, never, Scope.Scope> =>
  Effect.gen(function* () {
    const group = yield* makeEngineProcessGroup;
    const pending = new Map<string, Deferred.Deferred<PiResponse, PiConnectionLost>>();
    const records = yield* Queue.unbounded<PiRecord, Cause.Done>();
    const lost = yield* Deferred.make<PiConnectionLost>();
    let requests = 0;

    const engine = group.spawn({
      command: options.executable,
      args: ["--mode", "rpc", ...options.args],
      cwd: options.cwd,
      environment: options.environment,
      stripGitEnvironment: true,
      noColor: true,
    });

    // SAFETY: a write after Pi exited raises EPIPE on stdin; the exit itself is reported through `lost`.
    engine.child.stdin.on("error", () => undefined);

    const write = (record: PiCommand | PiReply | (PiCommand & { readonly id: string })) =>
      Effect.sync(() => {
        if (engine.child.stdin.writable) engine.child.stdin.write(`${JSON.stringify(record)}\n`);
      });

    const route = (record: PiRecord) =>
      Effect.suspend(() => {
        if (record.type !== "response") return Queue.offer(records, record);

        const response = Option.getOrUndefined(decodeResponse(record));
        const waiting = response?.id === undefined ? undefined : pending.get(response.id);

        if (!response || !waiting) return Effect.void;
        pending.delete(response.id!);

        const answer: PiResponse = response.success
          ? { success: true, data: response.data }
          : { success: false, error: response.error ?? `Pi refused ${String(record.command)}.` };

        return Deferred.succeed(waiting, answer);
      });

    yield* jsonLines(engine.child.stdout, PiRecord).pipe(
      Stream.runForEach(route),
      Effect.matchEffect({
        onFailure: (error) => Effect.succeed<PiConnectionLost>(error),
        onSuccess: () =>
          Effect.map(
            engine.exit,
            ({ exitCode, signal }): PiConnectionLost =>
              new EngineCrashed({ exitCode, signal, stderrTail: engine.stderrTail() }),
          ),
      }),
      Effect.flatMap((reason) =>
        Effect.gen(function* () {
          yield* Deferred.succeed(lost, reason);

          for (const waiting of pending.values()) yield* Deferred.fail(waiting, reason);
          pending.clear();
          yield* Queue.end(records);
        }),
      ),
      Effect.forkScoped,
    );

    yield* Effect.addFinalizer(() => Effect.sync(() => engine.child.stdin.end()));

    return {
      request: (command) =>
        Effect.suspend(() => {
          if (Deferred.isDoneUnsafe(lost)) return Effect.flatMap(Deferred.await(lost), Effect.fail);

          const id = `chef-${++requests}`;
          const response = Deferred.makeUnsafe<PiResponse, PiConnectionLost>();

          pending.set(id, response);

          return write({ ...command, id }).pipe(
            Effect.andThen(Deferred.await(response)),
            Effect.timeoutOrElse({
              duration: options.requestTimeout ?? requestTimeout,
              orElse: () =>
                // SAFETY: a silent Pi leaves the process up; kill it so Stop and Scope cleanup can finish.
                group.terminate.pipe(
                  Effect.ignore,
                  Effect.andThen(
                    Effect.fail(
                      new EngineProtocolError({
                        message: `Pi did not answer ${command.type} in time. Check the CLI and retry.`,
                      }),
                    ),
                  ),
                ),
            }),
            Effect.ensuring(Effect.sync(() => pending.delete(id))),
          );
        }),
      send: write,
      records: Stream.fromQueue(records),
      lost: Deferred.await(lost),
      terminate: group.terminate,
    };
  });
