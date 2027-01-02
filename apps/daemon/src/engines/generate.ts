import type { RunUsage } from "@chef/domain";
import { Effect, Match, Option, type Scope, Stream } from "effect";

import {
  EngineTurnFailed,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type GenerateInput,
  type GenerateResult,
  type GenerationProgress,
  type OpenSessionInput,
} from "./engine";

type Generated = { readonly structuredOutput: unknown; readonly usage: RunUsage | null };

const step = (
  input: GenerateInput,
  session: EngineSession,
  generated: Generated,
  event: EngineEvent,
): Effect.Effect<Generated, EngineError> => {
  const report = (progress: GenerationProgress, next: Generated) =>
    input.progress(progress).pipe(
      Effect.mapError((cause) => new EngineTurnFailed({ cause })),
      Effect.as(next),
    );

  return Match.value(event).pipe(
    Match.discriminatorsExhaustive("type")({
      "approval.requested": ({ requestId, request }) =>
        session
          .respond(
            requestId,
            Effect.succeed(
              input.tools.includes(request.toolName)
                ? { decision: "allow" as const }
                : { decision: "deny" as const, ...input.toolDenial },
            ),
          )
          .pipe(Effect.as(generated)),
      "generation.started": (progress) => report(progress, generated),
      "usage.reported": (progress) => report(progress, { ...generated, usage: progress.report }),
      "context.measured": () => Effect.succeed(generated),
      "turn.completed": ({ structuredOutput }) =>
        Effect.succeed({ ...generated, structuredOutput }),
      "session.ready": () => Effect.succeed(generated),
      "session.checkpoint": () => Effect.succeed(generated),
      "turn.started": () => Effect.succeed(generated),
      "message.delta": () => Effect.succeed(generated),
      "message.drafted": () => Effect.succeed(generated),
      "message.sent": () => Effect.succeed(generated),
      "reasoning.delta": () => Effect.succeed(generated),
      "tool.updated": () => Effect.succeed(generated),
      "interface.started": () => Effect.succeed(generated),
      "interface.delta": () => Effect.succeed(generated),
      "interface.shown": () => Effect.succeed(generated),
      "interface.withdrawn": () => Effect.succeed(generated),
      "tasks.updated": () => Effect.succeed(generated),
      notice: () => Effect.succeed(generated),
    }),
  );
};

export const generateInSession = (
  input: GenerateInput,
  openSession: (input: OpenSessionInput) => Effect.Effect<EngineSession, EngineError, Scope.Scope>,
): Effect.Effect<GenerateResult, EngineError> =>
  Effect.scoped(
    Effect.gen(function* () {
      const session = yield* openSession({
        runtime: input.runtime,
        environment: input.environment,
        workspace: input.workspace,
        options: input.options,
        resume: Option.none(),
        systemPrompt: input.systemPrompt,
        tools: input.tools,
        schema: input.schema,
      });

      yield* session.startTurn({ prompt: input.prompt, images: input.images });

      const generated = yield* Stream.runFoldEffect(
        session.events,
        (): Generated => ({ structuredOutput: undefined, usage: null }),
        (state, event) => step(input, session, state, event),
      );

      const token = yield* session.resumeToken;

      return { ...generated, sessionId: Option.getOrNull(Option.map(token, ({ value }) => value)) };
    }),
  );
