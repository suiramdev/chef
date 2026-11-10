import { Cause, Effect, Exit, Option, Schema } from "effect";

const SystemErrorFields = Schema.Struct({
  code: Schema.Union([Schema.String, Schema.Number]),
  syscall: Schema.optional(Schema.String),
});

export type SystemError = Error & typeof SystemErrorFields.Type;

const hasSystemErrorFields = Schema.is(SystemErrorFields);

export const isSystemError = (cause: unknown): cause is SystemError =>
  cause instanceof Error && hasSystemErrorFields(cause);

export const hasErrorCode = (cause: unknown, code: string): boolean =>
  isSystemError(cause) && cause.code === code;

export const noneOnErrorCode =
  (code: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<Option.Option<A>, E, R> =>
    effect.pipe(
      Effect.asSome,
      Effect.catchIf(
        (cause) => hasErrorCode(cause, code),
        () => Effect.succeedNone,
      ),
    );

export const attempt = <A>(evaluate: () => PromiseLike<A>): Effect.Effect<A, unknown> =>
  Effect.tryPromise({ try: evaluate, catch: (cause) => cause });

export const runPromise = <A, E>(effect: Effect.Effect<A, E>): Promise<A> =>
  Effect.runPromiseExit(effect).then(
    Exit.match({
      onSuccess: (value) => value,
      onFailure: (cause) => Promise.reject(Cause.squash(cause)),
    }),
  );
