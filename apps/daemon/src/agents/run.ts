import { Data, Effect, Match, Option, type Scope, Stream } from "effect";

import {
  EngineProtocolError,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
} from "../engines/engine";
import { unsupportedEngineOption } from "../engines/options";
import { EngineRegistry } from "../engines/registry";
import { attempt, runPromise } from "../shared/errors";
import type { AgentRequest, AgentResult } from "./request";

class AgentCallbackFailed extends Data.TaggedError("AgentCallbackFailed")<{
  readonly cause: unknown;
}> {}

const notify = (callback: () => Promise<void> | undefined) =>
  Effect.tryPromise({
    try: async () => {
      await callback();
    },
    catch: (cause) => new AgentCallbackFailed({ cause }),
  });

function dispatch(
  request: AgentRequest,
  session: EngineSession,
  event: EngineEvent,
): Effect.Effect<void, AgentCallbackFailed> {
  return Match.value(event).pipe(
    Match.discriminatorsExhaustive("type")({
      "session.ready": ({ resumeToken }) => notify(() => request.onSession?.(resumeToken.value)),
      "session.checkpoint": () => Effect.void,
      "turn.started": () => Effect.void,
      "message.delta": ({ text }) => notify(() => request.onText?.(text)),
      "message.drafted": () => Effect.void,
      "message.sent": ({ text }) => notify(() => request.onText?.(text)),
      "reasoning.delta": ({ text }) => notify(() => request.onThinking?.(text)),
      "tool.updated": ({ activity }) => notify(() => request.onToolActivity?.(activity)),
      "interface.started": () => Effect.void,
      "interface.delta": () => Effect.void,
      "interface.shown": () => Effect.void,
      "interface.withdrawn": () => Effect.void,
      "tasks.updated": () => Effect.void,
      // SAFETY: a pending decision must not hold back the stream, or other tool updates and the denial of this request on cancel would wait on the user.
      "approval.requested": ({ requestId, request: approval }) =>
        Effect.sync(() => {
          void runPromise(
            session.respond(
              requestId,
              attempt(() => request.onApproval(approval)),
            ),
          );
        }),
      "generation.started": ({ sessionId }) => notify(() => request.onUsage?.(null, sessionId)),
      "usage.reported": ({ report, sessionId }) =>
        notify(() => request.onUsage?.(report, sessionId)),
      "context.measured": () => Effect.void,
      notice: () => Effect.void,
      "turn.completed": () => Effect.void,
    }),
  );
}

export type TurnRequest = Omit<
  AgentRequest,
  "onSession" | "onText" | "onThinking" | "onToolActivity" | "onUsage" | "onApproval"
>;

export const failWithHistoricError = <E>(error: E | EngineError) =>
  Effect.fail(
    error instanceof EngineTurnFailed
      ? error.cause
      : error instanceof EngineUnavailable || error instanceof EngineProtocolError
        ? new Error(error.message)
        : error,
  );

export function runEngineTurn<A, E>(
  request: TurnRequest,
  consume: (session: EngineSession) => Effect.Effect<A, E, Scope.Scope>,
): Promise<A> {
  return runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const driver = yield* EngineRegistry.get(request.harnessId);
        const unsupported = unsupportedEngineOption(driver, { effort: request.effort });

        if (unsupported) return yield* unsupported;

        // SAFETY: a Stop can land while the engine is still starting; it abandons the opening and the scope stops the engine.
        const stopped = Effect.callback<never, EngineTurnFailed>((resume) => {
          const abort = () =>
            resume(Effect.fail(new EngineTurnFailed({ cause: request.signal.reason })));

          if (request.signal.aborted) abort();
          else request.signal.addEventListener("abort", abort, { once: true });

          return Effect.sync(() => request.signal.removeEventListener("abort", abort));
        });

        const input: OpenSessionInput = {
          runtime: request.runtime,
          environment: request.environment,
          workspace: {
            cwd: request.cwd,
            protectedDirectories: request.protectedDirectories,
            untrusted: request.untrustedWorkspace,
          },
          options: {
            model: request.model,
            effort: request.effort,
            approvalMode: request.approvalMode ?? "ask",
          },
          resume: Option.fromNullishOr(request.resume).pipe(
            Option.map((value) => ({
              engine: driver.kind,
              value,
              resumeAt: driver.capabilities.session.rewind
                ? (request.resumeAt ?? undefined)
                : undefined,
            })),
          ),
          effortControl: request.effortControl,
          messaging: request.messaging,
          systemPrompt: request.systemPrompt,
          instructions: request.instructions,
          interfaces: request.interfaces,
          tools: request.tools,
          schema: request.schema,
          onResult: request.onResult,
          mcp: request.mcp,
          skills: request.skills,
          agentManager: request.agentManager,
          missions: request.missions,
          messages: request.messages,
          collaborators: request.collaborators,
          subagents: request.subagents,
          credentials: request.credentials,
          rules: request.rules,
          ruleProposals: request.ruleProposals,
          agentSkills: request.agentSkills,
          transcript: request.transcript,
        };

        const session = yield* (
          request.keep
            ? request.keep.sessions.lease(request.keep, driver, input)
            : driver.openSession(input)
        ).pipe(Effect.raceFirst(stopped));

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const abort = () => Effect.runSync(session.interrupt(request.signal.reason));

            if (request.signal.aborted) abort();
            else request.signal.addEventListener("abort", abort, { once: true });

            return abort;
          }),
          (abort) => Effect.sync(() => request.signal.removeEventListener("abort", abort)),
        );

        yield* session.startTurn({
          prompt: request.prompt,
          standingContext: request.standingContext,
          userPrompt: request.userPrompt,
          images: request.images,
          silent: request.silent,
          spoken: request.spoken,
        });

        return yield* consume(session);
      }),
    ).pipe(Effect.catch(failWithHistoricError)),
  );
}

export function runAgent(request: AgentRequest): Promise<AgentResult> {
  const nothing: AgentResult = {};

  return runEngineTurn(request, (session) =>
    Stream.runFoldEffect(
      session.events,
      () => nothing,
      (result, event) =>
        event.type === "turn.completed"
          ? Effect.succeed({ structuredOutput: event.structuredOutput })
          : dispatch(request, session, event).pipe(Effect.as(result)),
    ).pipe(Effect.catchTag("AgentCallbackFailed", ({ cause }) => Effect.fail(cause))),
  );
}
