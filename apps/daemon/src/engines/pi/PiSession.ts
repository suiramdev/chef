import {
  Cause,
  Data,
  type Duration,
  Effect,
  Option,
  Queue,
  Schema,
  type Scope,
  Stream,
} from "effect";

import {
  EngineProtocolError,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
  type ResumeToken,
  type TurnInput,
} from "../Engine";
import { EngineOptionUnsupported, type EngineOption } from "../EngineOptions";
import {
  beginPiTurn,
  endPiTurn,
  idlePiState,
  mapPiRecord,
  PiSessionStats,
  piUsage,
  PiTurnOutcome,
} from "./PiMessages";
import {
  connectPi,
  type PiCommand,
  type PiConnection,
  type PiConnectionLost,
  type PiImage,
} from "./PiRpc";

type Envelope = Data.TaggedEnum<{
  Event: { readonly event: EngineEvent };
  End: {};
  Failure: { readonly error: EngineError };
}>;

const Envelope = Data.taggedEnum<Envelope>();

export interface PiRunOptions {
  readonly model?: string | null;
  readonly effort?: string | null;
}

export interface PiSession extends EngineSession {
  readonly steer: (message: TurnInput) => Effect.Effect<void, EngineError>;
  readonly followUp: (message: TurnInput) => Effect.Effect<void, EngineError>;
  readonly setOptions: (options: PiRunOptions) => Effect.Effect<void, EngineError>;
}

const abortGrace = "3 seconds";

const SessionState = Schema.Struct({
  sessionId: Schema.String,
  sessionFile: Schema.optional(Schema.String),
  model: Schema.optional(Schema.Struct({ provider: Schema.String, id: Schema.String })),
});

const SelectedModel = Schema.Struct({ provider: Schema.String, id: Schema.String });

const decodeState = Schema.decodeUnknownOption(SessionState);
const decodeStats = Schema.decodeUnknownOption(PiSessionStats);
const decodeModel = Schema.decodeUnknownOption(SelectedModel);
const decodeCancelled = Schema.decodeUnknownOption(Schema.Struct({ cancelled: Schema.Boolean }));
const decodeDisposition = Schema.decodeUnknownOption(Schema.Struct({ disposition: Schema.String }));

export function piModelSelection(
  model: string,
): Option.Option<{ readonly provider: string; readonly modelId: string }> {
  const slash = model.indexOf("/");

  return slash > 0 && slash < model.length - 1
    ? Option.some({ provider: model.slice(0, slash), modelId: model.slice(slash + 1) })
    : Option.none();
}

export function piLaunchArguments(input: OpenSessionInput): string[] {
  return [
    // SAFETY: never trust workspace resources; a checkout's .pi extensions, settings or MCP servers would run unapproved code.
    "--no-approve",
    ...(input.systemPrompt === undefined ? [] : ["--system-prompt", input.systemPrompt]),
    ...(input.tools === undefined
      ? []
      : input.tools.length === 0
        ? ["--no-tools"]
        : ["--tools", input.tools.join(",")]),
    ...input.launchArguments,
  ];
}

const piImages = (input: TurnInput): ReadonlyArray<PiImage> | undefined =>
  input.images?.map((image) => ({ type: "image", data: image.base64, mimeType: image.mediaType }));

const lostMessage = (lost: PiConnectionLost) =>
  new EngineProtocolError({ message: `Pi is no longer running. ${lost.message}` });

function applyOptions(
  connection: PiConnection,
  options: PiRunOptions,
): Effect.Effect<Option.Option<string>, EngineError> {
  const command = (option: EngineOption, request: PiCommand) =>
    connection.request(request).pipe(
      Effect.mapError(lostMessage),
      Effect.flatMap((response) =>
        response.success
          ? Effect.succeed(response.data)
          : Effect.fail(new EngineOptionUnsupported({ option, message: response.error })),
      ),
    );

  return Effect.gen(function* () {
    let selected = Option.none<string>();

    if (options.model) {
      const model = options.model;
      const selection = yield* Option.match(piModelSelection(model), {
        onNone: () =>
          Effect.fail(
            new EngineOptionUnsupported({
              option: "model",
              message: `Pi selects models as provider/model, so it can't use "${model}".`,
            }),
          ),
        onSome: Effect.succeed,
      });

      const data = yield* command("model", { type: "set_model", ...selection });

      selected = Option.map(decodeModel(data), ({ provider, id }) => `${provider}/${id}`);
    }

    if (options.effort)
      yield* command("effort", { type: "set_thinking_level", level: options.effort });

    return selected;
  });
}

interface Turn {
  readonly started: number;
  interrupted: boolean;
  reason: unknown;
  finishing: boolean;
}

export const openPiSession = (
  input: OpenSessionInput,
  requestTimeout?: Duration.Input,
): Effect.Effect<PiSession, EngineError, Scope.Scope> =>
  Effect.gen(function* () {
    // SAFETY: approval, plan and fast mode are refused upstream from the driver's capabilities; structured output has no capability check there.
    if (input.schema)
      return yield* new EngineOptionUnsupported({
        option: "structuredOutput",
        message: "Pi can't constrain a reply to a JSON schema.",
      });

    // SAFETY: Pi has no injection point for Chef's delegate MCP server, extra directories or protected paths; those inputs are dropped, and protected paths stay a prompt-level rule for Pi.
    const scope = yield* Effect.scope;
    const queue = yield* Queue.unbounded<Envelope>();
    const connection = yield* connectPi({
      executable: input.executable,
      args: piLaunchArguments(input),
      cwd: input.workspace.cwd,
      environment: input.environment,
      requestTimeout,
    });

    const opening = (command: PiCommand) =>
      connection
        .request(command)
        .pipe(
          Effect.mapError(
            (lost) => new EngineUnavailable({ message: `Pi couldn't start. ${lost.message}` }),
          ),
        );

    if (Option.isSome(input.resume)) {
      const response = yield* opening({
        type: "switch_session",
        sessionPath: input.resume.value.value,
      });

      if (!response.success)
        return yield* new EngineProtocolError({
          message: `Pi couldn't resume this conversation. ${response.error}`,
        });

      if (Option.exists(decodeCancelled(response.data), ({ cancelled }) => cancelled))
        return yield* new EngineProtocolError({
          message: "A Pi extension cancelled resuming this conversation.",
        });
    }

    const chosen = yield* applyOptions(connection, input.options);
    const described = yield* opening({ type: "get_state" });
    const native = described.success
      ? Option.getOrUndefined(decodeState(described.data))
      : undefined;

    if (!native)
      return yield* new EngineProtocolError({ message: "Pi didn't describe its session." });

    const nativeSessionId = native.sessionId;
    const resumeToken = Option.map(
      Option.fromNullishOr(native.sessionFile),
      (value): ResumeToken => ({ engine: "pi", value }),
    );

    let model = Option.getOrElse(chosen, () =>
      native.model ? `${native.model.provider}/${native.model.id}` : "pi",
    );

    let state = idlePiState;
    let turn: Turn | undefined;
    let lost: PiConnectionLost | undefined;
    let announced = false;

    const offer = (events: ReadonlyArray<EngineEvent>) =>
      Queue.offerAll(
        queue,
        events.map((event) => Envelope.Event({ event })),
      );

    // SAFETY: `expected` pins a late finisher (a prompt response, the abort grace) to its own turn, so it never ends a newer one.
    const finish = (outcome: PiTurnOutcome, expected?: Turn): Effect.Effect<void> =>
      Effect.suspend(() => {
        const current = turn;

        if (!current || current.finishing || (expected && expected !== current)) return Effect.void;
        current.finishing = true;
        state = endPiTurn(state);

        return Effect.gen(function* () {
          // SAFETY: Stop must not hang on get_session_stats; after interrupt we only wait briefly, then move on.
          if (!lost) {
            const statsRequest = connection.request({ type: "get_session_stats" });
            const stats = yield* Effect.option(
              current.interrupted
                ? statsRequest.pipe(
                    Effect.timeoutOrElse({
                      duration: "2 seconds",
                      orElse: () =>
                        Effect.fail(
                          new EngineProtocolError({
                            message: "Pi did not answer get_session_stats after stop.",
                          }),
                        ),
                    }),
                  )
                : statsRequest,
            );

            const usage = Option.flatMap(stats, (response) =>
              Option.map(response.success ? decodeStats(response.data) : Option.none(), (decoded) =>
                piUsage(decoded, {
                  model: Option.getOrElse(state.model, () => model),
                  complete: PiTurnOutcome.$is("Completed")(outcome),
                  durationMs: Date.now() - current.started,
                }),
              ),
            );

            yield* offer(Option.toArray(usage));
          }

          const ending = PiTurnOutcome.$match(outcome, {
            Completed: () => ({ status: "completed" as const, error: undefined }),
            Interrupted: () => ({
              status: "interrupted" as const,
              error: current.interrupted ? current.reason : new Error("Pi stopped the turn."),
            }),
            Failed: ({ error }) => ({ status: "failed" as const, error }),
          });

          const completed: Extract<EngineEvent, { type: "turn.completed" }> =
            ending.status === "failed"
              ? {
                  type: "turn.completed",
                  structuredOutput: undefined,
                  status: ending.status,
                  error: ending.error.message,
                }
              : { type: "turn.completed", structuredOutput: undefined, status: ending.status };

          yield* offer([completed]);

          turn = undefined;

          // SAFETY: consumers still read an unsuccessful turn from the stream failure, as they do for Claude.
          yield* Queue.offer(
            queue,
            ending.status === "completed"
              ? Envelope.End()
              : Envelope.Failure({ error: new EngineTurnFailed({ cause: ending.error }) }),
          );
        });
      });

    yield* connection.records.pipe(
      Stream.runForEach((record) =>
        Effect.suspend(() => {
          const mapped = mapPiRecord(state, record);

          state = mapped.state;

          return Effect.forEach(mapped.replies, connection.send, { discard: true }).pipe(
            Effect.andThen(offer(mapped.events)),
            Effect.andThen(
              Option.match(mapped.outcome, {
                onNone: () => Effect.void,
                onSome: (outcome) => Effect.asVoid(Effect.forkIn(finish(outcome), scope)),
              }),
            ),
          );
        }),
      ),
      Effect.andThen(connection.lost),
      Effect.flatMap((reason) => {
        lost = reason;

        return finish(PiTurnOutcome.Failed({ error: reason }));
      }),
      Effect.forkScoped,
    );

    const prompt = (turnInput: TurnInput, owner: Turn) =>
      connection
        .request({ type: "prompt", message: turnInput.prompt, images: piImages(turnInput) })
        .pipe(
          Effect.matchEffect({
            onFailure: (reason) => finish(PiTurnOutcome.Failed({ error: reason }), owner),
            onSuccess: (response) => {
              if (!response.success)
                return finish(PiTurnOutcome.Failed({ error: new Error(response.error) }), owner);

              const disposition = Option.getOrUndefined(decodeDisposition(response.data));

              if (disposition?.disposition === "handled")
                return finish(PiTurnOutcome.Completed(), owner);

              // SAFETY: an abort sent while Pi was still accepting the prompt can land before the run starts.
              return owner.interrupted && !owner.finishing
                ? connection.send({ type: "abort" })
                : Effect.void;
            },
          }),
        );

    const queueMessage = (type: "steer" | "follow_up") => (message: TurnInput) =>
      Effect.suspend(() => {
        if (!turn || turn.finishing)
          return Effect.fail(new EngineProtocolError({ message: "Pi has no running turn." }));

        return connection
          .request({ type, message: message.prompt, images: piImages(message) })
          .pipe(
            Effect.mapError(lostMessage),
            Effect.flatMap((response) =>
              response.success
                ? Effect.void
                : Effect.fail(new EngineProtocolError({ message: response.error })),
            ),
          );
      });

    return {
      events: Stream.fromEffectRepeat(
        Queue.take(queue).pipe(
          Effect.flatMap(
            Envelope.$match({
              Event: ({ event }): Effect.Effect<EngineEvent, EngineError | Cause.Done> =>
                Effect.succeed(event),
              End: () => Cause.done(),
              Failure: ({ error }) => Effect.fail(error),
            }),
          ),
        ),
      ),
      startTurn: (turnInput) =>
        Effect.suspend(() => {
          if (lost) return Effect.fail(lostMessage(lost));
          if (turn)
            return Effect.fail(
              new EngineProtocolError({
                message: "Pi runs one turn at a time; steer it or queue a follow-up instead.",
              }),
            );

          const owner: Turn = {
            started: Date.now(),
            interrupted: false,
            reason: undefined,
            finishing: false,
          };

          turn = owner;
          state = beginPiTurn(state);

          const ready = Option.match(resumeToken, {
            onNone: () => [],
            onSome: (token): EngineEvent[] =>
              announced ? [] : [{ type: "session.ready", resumeToken: token }],
          });

          announced = true;

          return offer([
            { type: "turn.started" },
            { type: "generation.started", sessionId: nativeSessionId },
            ...ready,
          ]).pipe(Effect.andThen(Effect.forkIn(prompt(turnInput, owner), scope)), Effect.asVoid);
        }),
      interrupt: (reason) =>
        Effect.suspend(() => {
          const owner = turn;

          if (!owner || owner.finishing) return Effect.void;

          owner.interrupted = true;
          owner.reason = reason ?? new Error("Pi stopped the turn.");

          return connection.send({ type: "abort" }).pipe(
            Effect.andThen(
              Effect.forkIn(
                Effect.sleep(abortGrace).pipe(
                  Effect.andThen(
                    Effect.suspend(() => {
                      // SAFETY: only kill when Pi still has not settled; a slow-but-healthy abort must live.
                      if (!owner || owner.finishing) return Effect.void;

                      return finish(PiTurnOutcome.Interrupted(), owner).pipe(
                        // SAFETY: if Pi ignores abort, killing the process is the last resort so the turn ends.
                        Effect.andThen(Effect.ignore(connection.terminate)),
                      );
                    }),
                  ),
                ),
                scope,
              ),
            ),
            Effect.asVoid,
          );
        }),
      respond: () =>
        Effect.fail(
          new EngineProtocolError({
            message: "Pi asks for no approvals, so there is nothing to answer.",
          }),
        ),
      steer: queueMessage("steer"),
      followUp: queueMessage("follow_up"),
      setOptions: (options) =>
        applyOptions(connection, options).pipe(
          Effect.tap((selected) =>
            Effect.sync(() => {
              model = Option.getOrElse(selected, () => model);
            }),
          ),
          Effect.asVoid,
        ),
      resumeToken: Effect.succeed(resumeToken),
    } satisfies PiSession;
  });
