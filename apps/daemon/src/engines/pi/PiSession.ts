import {
  Cause,
  Data,
  Deferred,
  Duration,
  Effect,
  Match,
  Option,
  Queue,
  Schema,
  type Scope,
  Stream,
} from "effect";

import type { AgentApprovalDecision, AgentApprovalRequest } from "../../agents";
import { attempt, runPromise } from "../../errors";
import {
  EngineProtocolError,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
  type ResumeToken,
  type TurnEffortControl,
  type TurnInput,
} from "../Engine";
import { EngineOptionUnsupported } from "../EngineOptions";
import {
  chefExtension,
  chefTools,
  delegateTool,
  questionTool,
  resultInstruction,
  resultTool,
  resultToolName,
  type ChefBridge,
} from "./PiChef";
import { confirmNo, confirmYes, type PiDialogHandler } from "./PiExtensionUi";
import {
  beginPiTurn,
  endPiTurn,
  idlePiState,
  interruptPiTurn,
  mapPiRecord,
  PiRecord,
  PiSessionStats,
  piUsage,
  PiTurnOutcome,
} from "./PiMessages";
import type {
  PiAccountRuntime,
  PiAgentSession,
  PiImage,
  PiModel,
  PiThinkingLevel,
} from "./PiRuntime";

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
  readonly turnEffort: TurnEffortControl;
}

// SAFETY: Stop stays bounded; an abort that hasn't settled by then still ends the turn, and closing the session disposes Pi, which kills its tool processes.
const abortGrace = Duration.seconds(3);

// SAFETY: closing a stdio MCP server escalates to SIGKILL of its process group within Pi's own timeouts; this only bounds a server that never answers.
const shutdownGrace = Duration.seconds(10);

// SAFETY: Pi answers a submit_result that breaks the schema with a tool error and lets the model try again, without limit; a model that keeps failing would otherwise send requests forever.
const resultAttempts = 3;

const decodeRecord = Schema.decodeUnknownOption(PiRecord);
const decodeStats = Schema.decodeUnknownOption(PiSessionStats);

const decodeThinkingLevel = Schema.decodeUnknownOption(
  Schema.Literals(["off", "minimal", "low", "medium", "high", "xhigh", "max"]),
);

export function piToolNames(
  tools: readonly string[],
): Effect.Effect<readonly string[], EngineProtocolError> {
  const unknown = tools.filter((name) => !chefTools.has(name));

  return unknown.length
    ? Effect.fail(new EngineProtocolError({ message: `Pi has no tool for ${unknown.join(", ")}.` }))
    : Effect.succeed([...new Set(tools.flatMap((name) => chefTools.get(name) ?? []))]);
}

export function piModelSelection(
  model: string,
): Option.Option<{ readonly provider: string; readonly modelId: string }> {
  const slash = model.indexOf("/");

  return slash > 0 && slash < model.length - 1
    ? Option.some({ provider: model.slice(0, slash), modelId: model.slice(slash + 1) })
    : Option.none();
}

const findModel = (pi: PiAccountRuntime, model: string): Effect.Effect<PiModel, EngineError> =>
  Option.match(piModelSelection(model), {
    onNone: () =>
      Effect.fail(
        new EngineOptionUnsupported({
          option: "model",
          message: `Pi selects models as provider/model, so it can't use "${model}".`,
        }),
      ),
    onSome: ({ provider, modelId }) =>
      attempt(() => pi.availableModel(provider, modelId)).pipe(
        Effect.mapError(
          (cause) =>
            new EngineUnavailable({
              message:
                `Pi couldn't read its models. ${cause instanceof Error ? cause.message : ""}`.trim(),
            }),
        ),
        Effect.flatMap((found) =>
          found
            ? Effect.succeed(found)
            : Effect.fail(
                new EngineOptionUnsupported({
                  option: "model",
                  message: `Pi has no configured provider for ${model}. Pick another model or set up its provider.`,
                }),
              ),
        ),
      ),
  });

const thinkingLevel = (effort: string): Effect.Effect<PiThinkingLevel, EngineOptionUnsupported> =>
  Option.match(decodeThinkingLevel(effort), {
    onNone: () =>
      Effect.fail(
        new EngineOptionUnsupported({
          option: "effort",
          message: `Pi has no "${effort}" thinking level.`,
        }),
      ),
    onSome: Effect.succeed,
  });

const piImages = (input: TurnInput): PiImage[] | undefined =>
  input.images?.map((image) => ({ type: "image", data: image.base64, mimeType: image.mediaType }));

const failure = (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause)));

const closedApproval: AgentApprovalDecision = {
  decision: "deny",
  message: "This request was interrupted.",
  interrupt: true,
};

const unanswered: AgentApprovalDecision = {
  decision: "deny",
  message: "Chef couldn't get a decision for this request.",
  interrupt: true,
};

export class PiResultMissing extends Data.TaggedError("PiResultMissing")<{
  readonly message: string;
}> {}

const withdrawn = (signal: AbortSignal) =>
  Effect.callback<AgentApprovalDecision>((resume) => {
    const abort = () => resume(Effect.succeed(closedApproval));

    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", abort));
  });

const modelName = (session: PiAgentSession) =>
  session.model ? `${session.model.provider}/${session.model.id}` : "pi";

interface Turn {
  readonly started: number;
  interrupted: boolean;
  reason: unknown;
  finishing: boolean;
}

export const openPiSession = (
  input: OpenSessionInput,
): Effect.Effect<PiSession, EngineError, Scope.Scope> =>
  Effect.gen(function* () {
    const pi = input.pi;

    // SAFETY: Chef's approvals, questions, delegation and structured result reach Pi through its inline extension and custom tools; protected paths gate reads there.
    const scope = yield* Effect.scope;
    const queue = yield* Queue.unbounded<Envelope>();
    const tools = input.tools === undefined ? undefined : yield* piToolNames(input.tools);
    const model = input.options.model ? yield* findModel(pi, input.options.model) : undefined;
    const level = input.options.effort ? yield* thinkingLevel(input.options.effort) : undefined;
    const approvals = new Map<string, Deferred.Deferred<AgentApprovalDecision, unknown>>();
    let requests = 0;
    let closed = false;
    let turn: Turn | undefined;
    let submitted: Option.Option<Schema.Json> = Option.none();
    let rejected = 0;

    const ask = (request: AgentApprovalRequest) => {
      const requestId = String(++requests);

      return Effect.gen(function* () {
        if (closed) return closedApproval;
        const decision = yield* Deferred.make<AgentApprovalDecision, unknown>();
        approvals.set(requestId, decision);
        yield* Queue.offer(
          queue,
          Envelope.Event({ event: { type: "approval.requested", requestId, request } }),
        );

        return yield* Deferred.await(decision).pipe(Effect.raceFirst(withdrawn(request.signal)));
      }).pipe(
        Effect.catch(() => Effect.succeed(unanswered)),
        Effect.ensuring(Effect.sync(() => approvals.delete(requestId))),
      );
    };

    const bridge: ChefBridge = {
      cwd: input.workspace.cwd,
      protectedDirectories: input.workspace.protectedDirectories ?? [],
      ask: (request) => runPromise(ask(request)),
      // SAFETY: a caller's own stop reason wins over the denial its abort produced.
      stop: (reason) => {
        const owner = turn;

        if (!owner || owner.finishing || owner.interrupted) return;
        owner.interrupted = true;
        owner.reason = reason;
      },
    };

    // SAFETY: extensions run in full conversation sessions only; a child restricted to named tools or a structured generation never executes user extension code.
    const extensions = input.tools === undefined && input.schema === undefined;

    // SAFETY: an extension's dialogs become Chef questions, which always wait for the user even in auto approval mode; a confirm is a Yes/No question for that reason, and a free-text prompt is a question without options. A denial or a closed session answers the way Pi's headless modes do: cancelled.
    const dialog: PiDialogHandler = async (request) => {
      const { detail, options } = Match.value(request).pipe(
        Match.discriminatorsExhaustive("kind")({
          select: (select) => ({
            detail: undefined,
            options: select.options.map((label) => ({ label, description: "" })),
          }),
          confirm: (confirm) => ({
            detail: confirm.message,
            options: [
              { label: confirmYes, description: "" },
              { label: confirmNo, description: "" },
            ],
          }),
          input: (field) => ({ detail: field.placeholder, options: [] }),
          editor: (field) => ({ detail: field.prefill, options: [] }),
        }),
      );

      const question =
        request.kind === "confirm" && detail ? `${request.title}\n\n${detail}` : request.title;

      const decision = await bridge.ask({
        toolName: "Extension",
        input: JSON.stringify({ kind: request.kind, title: request.title, detail }),
        questions: [{ question, options, multiSelect: false }],
        signal: request.signal ?? new AbortController().signal,
      });

      return decision.decision === "deny" ? undefined : (decision.answers?.[question] ?? "");
    };

    // SAFETY: questions belong to full sessions; a run restricted to named tools, such as a child or a generation, gets none.
    const customTools = [
      ...(input.tools === undefined ? [questionTool(bridge)] : []),
      ...(input.delegate ? [delegateTool(input.delegate)] : []),
      ...(input.schema
        ? [
            resultTool(input.schema, (value) => {
              submitted = Option.some(value);
            }),
          ]
        : []),
    ];

    const { session, bound } = yield* Effect.acquireRelease(
      attempt(() =>
        pi.createSession({
          cwd: input.workspace.cwd,
          resume: Option.getOrNull(Option.map(input.resume, (token) => token.value)),
          environment: input.environment,
          systemPrompt: input.systemPrompt,
          tools,
          model,
          thinkingLevel: level,
          extension: chefExtension(bridge),
          customTools,
          appendSystemPrompt: input.schema ? resultInstruction : undefined,
          mcp: input.mcp,
          extensions,
          dialog,
          notify: (level, text) =>
            Queue.offerUnsafe(
              queue,
              Envelope.Event({ event: { type: "notice", level, text: text.slice(0, 2048) } }),
            ),
        }),
      ).pipe(
        Effect.mapError(
          (cause) =>
            new EngineUnavailable({
              message: `Pi couldn't start. ${failure(cause).message}`,
            }),
        ),
      ),
      ({ session: opened, bound: starting }) =>
        Effect.gen(function* () {
          // SAFETY: session_start (extensions, MCP connections) may still be running; shutting down before it ends would let it start MCP servers nothing closes.
          yield* attempt(() => starting).pipe(
            Effect.timeoutOrElse({ duration: shutdownGrace, orElse: () => Effect.void }),
            Effect.ignore,
          );

          if (opened.isStreaming)
            yield* attempt(() => opened.abort()).pipe(
              Effect.timeoutOrElse({ duration: abortGrace, orElse: () => Effect.void }),
              Effect.ignore,
            );

          // SAFETY: Pi closes MCP connections on session_shutdown, which dispose doesn't emit; then dispose aborts Pi's agent and running bash, whose whole process group is killed, so no tool or MCP server process outlives the session.
          yield* attempt(() =>
            opened.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }),
          ).pipe(
            Effect.timeoutOrElse({ duration: shutdownGrace, orElse: () => Effect.void }),
            Effect.ignore,
          );

          opened.dispose();
        }),
    );

    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        closed = true;

        for (const decision of approvals.values())
          yield* Deferred.succeed(decision, closedApproval);
      }),
    );

    // SAFETY: a structured run counts the submit_result calls Pi rejected this turn; reaching the cap ends Pi's run before it asks the model again, and the turn then fails for lack of a result.
    if (input.schema !== undefined) {
      const agent = session.agent;
      const finishTurn = agent.finishTurn;

      agent.finishTurn = (finished, signal) => {
        rejected += finished.toolResults.filter(
          (result) => result.toolName === resultToolName && result.isError,
        ).length;

        return rejected >= resultAttempts ? { action: "end" } : finishTurn?.(finished, signal);
      };
    }

    const resolved = session.model;
    // SAFETY: with no provider the SDK returns an "unknown/unknown" placeholder model, so the chosen model must be one Pi can actually reach.
    const reachable = resolved
      ? yield* attempt(() => pi.availableModel(resolved.provider, resolved.id)).pipe(
          Effect.orElseSucceed(() => undefined),
        )
      : undefined;

    if (!reachable)
      return yield* new EngineUnavailable({
        message:
          "Pi has no model provider configured. Configure one for Pi in Chef Settings, then try again.",
      });

    const resumeToken = Option.map(
      Option.fromNullishOr(session.sessionFile),
      (value): ResumeToken => ({ engine: "pi", value }),
    );

    let state = idlePiState;
    let announced = false;

    const offer = (events: ReadonlyArray<EngineEvent>) =>
      Queue.offerAllUnsafe(
        queue,
        events.map((event) => Envelope.Event({ event })),
      );

    // SAFETY: `owner` pins a late finisher (a rejected prompt, the abort grace) to its own turn, so it never ends a newer one.
    const finish = (reported: PiTurnOutcome, owner: Turn) => {
      if (turn !== owner || owner.finishing) return;
      owner.finishing = true;
      state = endPiTurn(state);

      const outcome =
        input.schema !== undefined &&
        PiTurnOutcome.$is("Completed")(reported) &&
        Option.isNone(submitted)
          ? PiTurnOutcome.Failed({
              error: new PiResultMissing({
                message:
                  rejected >= resultAttempts
                    ? `The model's result didn't match the expected shape after ${resultAttempts} tries, so Pi returned no structured result.`
                    : `Pi finished without calling ${resultToolName}, so it returned no structured result.`,
              }),
            })
          : reported;

      const usage = Option.map(decodeStats(session.getSessionStats()), (stats) =>
        piUsage(stats, {
          model: Option.getOrElse(state.model, () => modelName(session)),
          complete: PiTurnOutcome.$is("Completed")(outcome),
          durationMs: Date.now() - owner.started,
        }),
      );

      const ending = PiTurnOutcome.$match(outcome, {
        Completed: () => ({ status: "completed" as const, error: undefined }),
        Interrupted: () => ({
          status: "interrupted" as const,
          error: owner.interrupted ? owner.reason : new Error("Pi stopped the turn."),
        }),
        Failed: ({ error }) => ({ status: "failed" as const, error }),
      });

      offer([
        ...Option.toArray(usage),
        ending.status === "failed"
          ? {
              type: "turn.completed",
              structuredOutput: undefined,
              status: ending.status,
              error: ending.error.message,
            }
          : {
              type: "turn.completed",
              structuredOutput: Option.getOrUndefined(submitted),
              status: ending.status,
            },
      ]);

      turn = undefined;

      // SAFETY: consumers still read an unsuccessful turn from the stream failure.
      Queue.offerUnsafe(
        queue,
        ending.status === "completed"
          ? Envelope.End()
          : Envelope.Failure({ error: new EngineTurnFailed({ cause: ending.error }) }),
      );
    };

    const unsubscribe = session.subscribe((event) => {
      const record = Option.getOrUndefined(decodeRecord(event));

      if (!record) return;

      const mapped = mapPiRecord(state, record);
      state = mapped.state;
      offer(mapped.events);

      const owner = turn;

      if (owner && Option.isSome(mapped.outcome)) finish(mapped.outcome.value, owner);
    });

    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe));

    // SAFETY: the engine prompt is Chef's wrapped text; only the user's own text, when it starts with a /name one of the session's extensions registered, runs that command instead, as in Pi itself. Nothing else dispatches or expands: no skill or template expands from the user's text.
    const extensionCommand = (input: TurnInput): string | undefined => {
      const text = input.userPrompt?.trim();
      const name = extensions && text ? /^\/(\S+)/.exec(text)?.[1] : undefined;

      return name !== undefined && session.extensionRunner.getCommand(name) !== undefined
        ? text
        : undefined;
    };

    const prompt = (turnInput: TurnInput, owner: Turn) =>
      attempt(async () => {
        // SAFETY: session_start (extension startup, MCP connections) finishes before the first prompt, so extensions see the session they set up before any input or tool call.
        await bound;

        // SAFETY: a turn stopped while session_start ran must not prompt the closing session, which would start a provider request after Stop.
        if (closed || turn !== owner || owner.interrupted) return;

        const command = extensionCommand(turnInput);

        return session.prompt(command ?? turnInput.prompt, {
          images: piImages(turnInput),
          expandPromptTemplates: command !== undefined,
          source: "rpc",
          preflightResult: (disposition) => {
            if (disposition === "handled") finish(PiTurnOutcome.Completed(), owner);
          },
        });
      }).pipe(
        // SAFETY: Pi emits agent_settled before prompt() resolves, so a run ends the turn from the event stream; a prompt queued during settling resolves early and its run settles later.
        Effect.catch((cause) =>
          Effect.sync(() => finish(PiTurnOutcome.Failed({ error: failure(cause) }), owner)),
        ),
      );

    // SAFETY: asked of the session's current model, since setOptions may have switched it; a model Pi can't describe never takes a mid-turn change.
    const midTurnEffort = Effect.suspend(() => {
      const current = session.model;

      return current
        ? attempt(() => pi.midTurnEffort(current)).pipe(Effect.orElseSucceed(() => false))
        : Effect.succeed(false);
    });

    const running = () => turn !== undefined && !turn.finishing && !turn.interrupted;

    const turnEffort: TurnEffortControl = {
      supported: midTurnEffort,
      // SAFETY: Pi reads the thinking level again before the running turn's next model request, and its transport turns the change into a cache-preserving per-message control; the turn is never restarted. Without a running turn, or on a model that would lose its cache, nothing changes and the next turn applies its own level.
      apply: (effort) =>
        Effect.gen(function* () {
          const level = yield* thinkingLevel(effort);

          if (!running() || !(yield* midTurnEffort) || !running()) return false;

          session.setThinkingLevel(level);

          return true;
        }),
    };

    const queueMessage = (deliver: "steer" | "followUp") => (message: TurnInput) =>
      Effect.suspend(() => {
        if (!turn || turn.finishing)
          return Effect.fail(new EngineProtocolError({ message: "Pi has no running turn." }));

        const command = extensionCommand(message);

        // SAFETY: Pi runs an extension command at once, even mid-turn; it never queues as a message.
        return attempt(async () => {
          if (command === undefined) await session[deliver](message.prompt, piImages(message));
          else
            await session.prompt(command, {
              expandPromptTemplates: true,
              streamingBehavior: deliver,
              source: "rpc",
            });
        }).pipe(
          Effect.mapError((cause) => new EngineProtocolError({ message: failure(cause).message })),
          Effect.asVoid,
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
          submitted = Option.none();
          rejected = 0;

          offer([
            { type: "turn.started" },
            { type: "generation.started", sessionId: session.sessionId },
            ...Option.match(resumeToken, {
              onNone: () => [],
              onSome: (token): EngineEvent[] =>
                announced ? [] : [{ type: "session.ready", resumeToken: token }],
            }),
          ]);

          announced = true;

          return Effect.asVoid(Effect.forkIn(prompt(turnInput, owner), scope));
        }),
      interrupt: (reason) =>
        Effect.suspend(() => {
          const owner = turn;

          if (!owner || owner.finishing) return Effect.void;

          owner.interrupted = true;
          owner.reason = reason ?? new Error("Pi stopped the turn.");
          state = interruptPiTurn(state);

          return Effect.asVoid(
            Effect.forkIn(
              attempt(() => session.abort()).pipe(
                Effect.timeoutOrElse({ duration: abortGrace, orElse: () => Effect.void }),
                Effect.ignore,
                Effect.andThen(Effect.sync(() => finish(PiTurnOutcome.Interrupted(), owner))),
              ),
              scope,
            ),
          );
        }),
      respond: (requestId, response) =>
        Effect.exit(response).pipe(
          Effect.flatMap((exit) => {
            const decision = approvals.get(requestId);

            return decision ? Deferred.done(decision, exit) : Effect.void;
          }),
          Effect.asVoid,
        ),
      steer: queueMessage("steer"),
      followUp: queueMessage("followUp"),
      setOptions: (options) =>
        Effect.gen(function* () {
          if (options.model) {
            const selected = yield* findModel(pi, options.model);

            yield* attempt(() => session.setModel(selected)).pipe(
              Effect.mapError(
                (cause) =>
                  new EngineOptionUnsupported({ option: "model", message: failure(cause).message }),
              ),
            );
          }

          if (options.effort) session.setThinkingLevel(yield* thinkingLevel(options.effort));
        }),
      turnEffort,
      resumeToken: Effect.succeed(resumeToken),
    } satisfies PiSession;
  });
