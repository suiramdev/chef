import type { RunUsage } from "@chef/domain";
import { Effect, Match, Option, Stream } from "effect";

import {
  EngineTurnFailed,
  type EngineError,
  type EngineEvent,
  type GenerateInput,
  type GenerateResult,
  type GenerationProgress,
} from "../Engine";
import type { OpenCodeServers } from "./OpenCodeServer";
import {
  openOpenCodeSession,
  type OpenCodeEngineSession,
  type OpenCodeSessionTiming,
} from "./OpenCodeSession";

type Generated = { readonly structuredOutput: unknown; readonly usage: RunUsage | null };

const step = (
  input: GenerateInput,
  session: OpenCodeEngineSession,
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
      "approval.requested": ({ requestId }) =>
        session
          .respond(requestId, Effect.succeed({ decision: "deny" as const, ...input.toolDenial }))
          .pipe(Effect.as(generated)),
      "generation.started": (progress) => report(progress, generated),
      "usage.reported": (progress) => report(progress, { ...generated, usage: progress.report }),
      "turn.completed": ({ structuredOutput }) =>
        Effect.succeed({ ...generated, structuredOutput }),
      "session.ready": () => Effect.succeed(generated),
      "session.checkpoint": () => Effect.succeed(generated),
      "turn.started": () => Effect.succeed(generated),
      "message.delta": () => Effect.succeed(generated),
      "reasoning.delta": () => Effect.succeed(generated),
      "tool.updated": () => Effect.succeed(generated),
      notice: () => Effect.succeed(generated),
    }),
  );
};

export const generateWithOpenCode =
  (servers: OpenCodeServers, timing: OpenCodeSessionTiming) =>
  (input: GenerateInput): Effect.Effect<GenerateResult, EngineError> =>
    Effect.scoped(
      Effect.gen(function* () {
        const session = yield* openOpenCodeSession(
          servers,
          timing,
          {
            executable: input.executable,
            environment: input.environment,
            launchArguments: input.launchArguments,
            workspace: input.workspace,
            options: { ...input.options, fastMode: false },
            resume: Option.none(),
            systemPrompt: input.systemPrompt,
            schema: input.schema,
          },
          { kind: "generation", tools: input.tools },
        );

        // SAFETY: a one-shot generation is not a conversation the user can resume, so it must not linger in OpenCode's session list.
        yield* Effect.addFinalizer(() => session.discard);
        yield* session.startTurn({ prompt: input.prompt, images: input.images });

        const generated = yield* Stream.runFoldEffect(
          session.events,
          (): Generated => ({ structuredOutput: undefined, usage: null }),
          (state, event) => step(input, session, state, event),
        );

        const token = yield* session.resumeToken;

        return {
          ...generated,
          sessionId: Option.getOrNull(Option.map(token, ({ value }) => value)),
        };
      }),
    );
