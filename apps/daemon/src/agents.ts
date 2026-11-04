import type {
  ApprovalMode,
  ApprovalQuestion,
  EffortLevel,
  HarnessId,
  RunUsage,
  ToolActivity,
} from "@chef/domain";
import { Data, Effect, Match, Option, type Scope, Stream } from "effect";

import {
  EngineProtocolError,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineError,
  type EngineEvent,
  type EngineSession,
} from "./engines/Engine";
import { effectiveApprovalMode, unsupportedEngineOption } from "./engines/EngineOptions";
import { EngineRegistry } from "./engines/EngineRegistry";
import { attempt, runPromise } from "./errors";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export type AgentApprovalAction =
  | { kind: "command"; command: string }
  | { kind: "file-edit"; path: string };

export interface AgentApprovalRequest {
  toolName: string;
  input: string;
  callId?: string;
  questions?: readonly ApprovalQuestion[];
  plan?: string;
  action?: AgentApprovalAction;
  signal: AbortSignal;
}

export interface AgentApprovalDecision {
  decision: "allow" | "deny";
  answers?: Readonly<Record<string, string>>;
  message?: string;
  interrupt?: boolean;
}

export interface AgentResult {
  structuredOutput?: unknown;
}

export interface AgentDelegate {
  description: string;
  run(
    mission: string,
    tools: readonly string[] | undefined,
    signal: AbortSignal | undefined,
  ): Promise<{ text: string; isError: boolean }>;
}

export const agentImageMediaTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export interface AgentImage {
  mediaType: (typeof agentImageMediaTypes)[number];
  base64: string;
}

export interface AgentRequest {
  harnessId: HarnessId;
  executable: string;
  environment: Readonly<Record<string, string | undefined>>;
  model: string | null;
  effort: EffortLevel | null;
  fastMode: boolean;
  planMode?: boolean;
  approvalMode?: ApprovalMode;
  launchArguments: readonly string[];
  autoCompactWindow: number | null;
  prompt: string;
  images?: ReadonlyArray<AgentImage>;
  cwd: string;
  directories: string[];
  protectedDirectories?: readonly string[];
  resume: string | null;
  resumeAt?: string | null;
  signal: AbortSignal;
  schema?: { readonly [key: string]: Json };
  systemPrompt?: string;
  onSession?(sessionId: string): Promise<void>;
  onText?(text: string): Promise<void>;
  onThinking?(text: string): Promise<void>;
  onToolActivity?(activity: ToolActivity): Promise<void>;
  onUsage?(report: RunUsage | null, sessionId: string | null): Promise<void>;
  onApproval(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
  tools?: readonly string[];
  delegate?: AgentDelegate;
}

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
      "reasoning.delta": ({ text }) => notify(() => request.onThinking?.(text)),
      "tool.updated": ({ activity }) => notify(() => request.onToolActivity?.(activity)),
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
        const approvalMode = effectiveApprovalMode(driver, request.approvalMode);
        const unsupported = unsupportedEngineOption(driver, {
          effort: request.effort,
          fastMode: request.fastMode,
          planMode: request.planMode ?? false,
          approvalMode,
        });

        if (unsupported) return yield* unsupported;

        // SAFETY: a Stop can land while the engine is still starting; it abandons the opening and the scope stops the engine.
        const stopped = Effect.callback<never, EngineTurnFailed>((resume) => {
          const abort = () =>
            resume(Effect.fail(new EngineTurnFailed({ cause: request.signal.reason })));

          if (request.signal.aborted) abort();
          else request.signal.addEventListener("abort", abort, { once: true });

          return Effect.sync(() => request.signal.removeEventListener("abort", abort));
        });

        const session = yield* driver
          .openSession({
            executable: request.executable,
            environment: request.environment,
            launchArguments: request.launchArguments,
            workspace: {
              cwd: request.cwd,
              additionalDirectories: request.directories,
              protectedDirectories: request.protectedDirectories,
            },
            options: {
              model: request.model,
              effort: request.effort,
              fastMode: request.fastMode,
              planMode: request.planMode,
              approvalMode,
              autoCompactWindow: request.autoCompactWindow,
            },
            resume: Option.fromNullishOr(request.resume).pipe(
              Option.map((value) => ({
                engine: driver.kind,
                value,
                cwd: request.cwd,
                resumeAt: driver.capabilities.session.rewind
                  ? (request.resumeAt ?? undefined)
                  : undefined,
              })),
            ),
            // SAFETY: Chef's delegate tool is an injected MCP tool; an engine that can't inject one runs without delegation.
            delegate: driver.capabilities.tools.mcpInjection ? request.delegate : undefined,
            systemPrompt: request.systemPrompt,
            tools: request.tools,
            schema: request.schema,
          })
          .pipe(Effect.raceFirst(stopped));

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const abort = () => Effect.runSync(session.interrupt(request.signal.reason));

            if (request.signal.aborted) abort();
            else request.signal.addEventListener("abort", abort, { once: true });

            return abort;
          }),
          (abort) => Effect.sync(() => request.signal.removeEventListener("abort", abort)),
        );

        yield* session.startTurn({ prompt: request.prompt, images: request.images });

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
