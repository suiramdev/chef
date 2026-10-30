import {
  createSdkMcpServer,
  query,
  tool,
  type Options,
  type Query,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import {
  Cause,
  Data,
  Deferred,
  Effect,
  Option,
  Queue,
  Ref,
  type Scope,
  Stream,
  Schema,
} from "effect";
import { z } from "zod";

import type { AgentApprovalDecision, AgentApprovalRequest, AgentImage } from "../../agents";
import { attempt, runPromise } from "../../errors";
import {
  EngineProtocolError,
  EngineTurnFailed,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
  type TurnInput,
} from "../Engine";
import { makeEngineProcessGroup } from "../EngineProcess";
import {
  endOfMessages,
  initialTurnState,
  mapClaudeMessage,
  mapToolPermission,
  TurnOutcome,
} from "./ClaudeMessages";
import { approvalRequest, claudeSettings, permissionResult } from "./ClaudePermissions";

type Envelope = Data.TaggedEnum<{
  Event: { readonly event: EngineEvent; readonly consumed?: Deferred.Deferred<void> };
  End: {};
  Failure: { readonly error: EngineError };
}>;

const Envelope = Data.taggedEnum<Envelope>();

export const stoppedCliMessage = "Claude Code process terminated by signal SIGKILL";

const closedApproval: AgentApprovalDecision = {
  decision: "deny",
  message: "This request was interrupted.",
  interrupt: true,
};

const hasAbortSignal = Schema.is(Schema.Struct({ signal: Schema.instanceOf(AbortSignal) }));

async function* userMessage(
  text: string,
  images: ReadonlyArray<AgentImage>,
  keepOpenUntil: Promise<void>,
): AsyncGenerator<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        ...images.map((image) => ({
          type: "image" as const,
          source: { type: "base64" as const, media_type: image.mediaType, data: image.base64 },
        })),
        { type: "text", text },
      ],
    },
  };

  // SAFETY: the input stays open past the first result, so a background task can wake the CLI for a follow-up turn.
  await keepOpenUntil;
}

function delegateServer(delegate: NonNullable<OpenSessionInput["delegate"]>) {
  return createSdkMcpServer({
    name: "chef",
    version: "1.0.0",
    tools: [
      tool(
        "delegate",
        delegate.description,
        { task: z.string(), tools: z.array(z.string()).optional() },
        async (input, extra) => {
          const result = await delegate.run(
            input.task,
            input.tools,
            hasAbortSignal(extra) ? extra.signal : undefined,
          );

          return { content: [{ type: "text", text: result.text }], isError: result.isError };
        },
      ),
    ],
  });
}

export const openClaudeSession = (
  input: OpenSessionInput,
): Effect.Effect<EngineSession, never, Scope.Scope> =>
  Effect.gen(function* () {
    const queue = yield* Queue.unbounded<Envelope>();
    const resumeToken = yield* Ref.make(input.resume);
    const processes = yield* makeEngineProcessGroup;
    const interruption = new AbortController();
    const unconsumed = new Set<Deferred.Deferred<void>>();
    const approvals = new Map<string, Deferred.Deferred<AgentApprovalDecision, unknown>>();
    const resume = Option.getOrNull(Option.map(input.resume, (token) => token.value));
    const resumeAt = Option.getOrUndefined(input.resume)?.resumeAt;
    let requests = 0;
    let closed = false;
    let pulled: Deferred.Deferred<void> | undefined;
    let turn: Promise<void> | undefined;

    const deliver = (event: EngineEvent) =>
      Effect.gen(function* () {
        if (closed) return yield* Effect.interrupt;
        if (event.type === "session.ready")
          yield* Ref.set(resumeToken, Option.some(event.resumeToken));

        const consumed = yield* Deferred.make<void>();
        unconsumed.add(consumed);
        yield* Queue.offer(queue, Envelope.Event({ event, consumed }));
        yield* Deferred.await(consumed);
      });

    const dispatch = (events: ReadonlyArray<EngineEvent>) =>
      runPromise(Effect.forEach(events, deliver, { discard: true }));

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

        return yield* Deferred.await(decision);
      }).pipe(Effect.ensuring(Effect.sync(() => approvals.delete(requestId))));
    };

    const runTurn = ({ prompt, images }: TurnInput) =>
      Effect.suspend(() => {
        const signal = interruption.signal;

        if (signal.aborted) return Effect.fail(signal.reason);

        const sdkAbort = new AbortController();
        const inputOpen = Promise.withResolvers<void>();
        let activeQuery: Query | undefined;
        let stderrTail = () => "";
        let spawned = false;
        let cleanup: Promise<void> | undefined;
        let state = initialTurnState({ cwd: input.workspace.cwd, resume });

        const stop = (): Promise<void> => {
          cleanup ??= runPromise(
            processes.terminate.pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  inputOpen.resolve();
                  sdkAbort.abort(signal.reason);
                  activeQuery?.close();
                }),
              ),
            ),
          ).catch((cause: unknown) => {
            cleanup = undefined;

            throw cause;
          });

          return cleanup;
        };

        const abort = () => {
          void stop().catch(() => undefined);
        };

        signal.addEventListener("abort", abort, { once: true });

        const options: Options = {
          pathToClaudeCodeExecutable: input.executable,
          model: input.options.model ?? undefined,
          effort: input.options.effort ?? undefined,
          env: { ...input.environment },
          cwd: input.workspace.cwd,
          additionalDirectories: input.workspace.additionalDirectories,
          resume: resume ?? undefined,
          abortController: sdkAbort,
          permissionMode: input.options.planMode ? "plan" : "default",
          // SAFETY: load only user settings; workspace .claude settings can add hooks that run shell commands unapproved.
          settingSources: ["user"],
          disallowedTools: ["Task", "Agent"],
          settings: claudeSettings({
            protectedDirectories: input.workspace.protectedDirectories,
            autoCompactWindow: input.options.autoCompactWindow,
            fastMode: input.options.fastMode,
          }),
          canUseTool: async (toolName, toolInput, permission) => {
            const mapped = mapToolPermission(state, {
              toolName,
              input: toolInput,
              toolUseID: permission.toolUseID,
              agentID: permission.agentID,
            });

            state = mapped.state;
            await dispatch(mapped.events);

            const request = approvalRequest(toolName, toolInput, permission);

            return permissionResult(request, toolInput, await runPromise(ask(request)));
          },
          includePartialMessages: true,
          systemPrompt: input.systemPrompt ?? { type: "preset", preset: "claude_code" },
          spawnClaudeCodeProcess: ({ command, args, cwd, env }) => {
            const environment = { ...env };

            if (input.delegate) environment.MCP_TOOL_TIMEOUT ??= String(6 * 60 * 60 * 1000);

            const engine = processes.spawn({
              command,
              args: [...args, ...input.launchArguments],
              cwd,
              environment,
              stripGitEnvironment: true,
            });

            stderrTail = engine.stderrTail;
            spawned = true;

            if (signal.aborted) abort();

            return engine.child;
          },
        };

        // SAFETY: a rewound session forks at its checkpoint, leaving the original transcript intact.
        if (resume && resumeAt) {
          options.resumeSessionAt = resumeAt;
          options.forkSession = true;
        }

        if (input.delegate) options.mcpServers = { chef: delegateServer(input.delegate) };
        if (input.tools) options.tools = [...input.tools];
        if (input.schema) {
          options.tools = input.tools ? [...input.tools] : [];
          options.outputFormat = { type: "json_schema", schema: input.schema };
        }

        return attempt(async () => {
          await runPromise(deliver({ type: "generation.started", sessionId: resume }));
          activeQuery = query({
            prompt: userMessage(prompt, images ?? [], inputOpen.promise),
            options,
          });

          for await (const message of activeQuery) {
            signal.throwIfAborted();

            const mapped = mapClaudeMessage(state, message);
            state = mapped.state;
            await dispatch(
              (message.type === "assistant" || message.type === "user") &&
                message.parent_tool_use_id === null &&
                message.uuid &&
                message.session_id
                ? [
                    ...mapped.events,
                    {
                      type: "session.checkpoint",
                      sessionId: message.session_id,
                      checkpoint: message.uuid,
                    },
                  ]
                : mapped.events,
            );

            if (Option.isSome(mapped.outcome)) {
              if (TurnOutcome.$is("Failed")(mapped.outcome.value)) throw mapped.outcome.value.error;
              break;
            }
          }

          signal.throwIfAborted();

          const outcome = endOfMessages(state, stderrTail());

          if (TurnOutcome.$is("Failed")(outcome)) throw outcome.error;

          return outcome;
        }).pipe(
          // SAFETY: stop() kills the CLI before aborting the SDK, so the SDK reports either the SIGKILL exit or a quiet end depending on which it notices first; once Chef interrupted, the outcome no longer depends on that race.
          Effect.mapError((cause) =>
            signal.aborted ? (spawned ? new Error(stoppedCliMessage) : signal.reason) : cause,
          ),
          Effect.ensuring(
            Effect.gen(function* () {
              signal.removeEventListener("abort", abort);
              yield* attempt(stop).pipe(Effect.orDie);
            }),
          ),
        );
      });

    const start = (turnInput: TurnInput) =>
      runPromise(
        runTurn(turnInput).pipe(
          Effect.matchEffect({
            onFailure: (cause) =>
              Queue.offer(queue, Envelope.Failure({ error: new EngineTurnFailed({ cause }) })),
            onSuccess: ({ structuredOutput }) =>
              Queue.offerAll(queue, [
                Envelope.Event({ event: { type: "turn.completed", structuredOutput } }),
                Envelope.End(),
              ]),
          }),
          Effect.asVoid,
        ),
      );

    const pull = Effect.suspend(() => {
      const previous = pulled;
      pulled = undefined;

      return previous
        ? Effect.sync(() => unconsumed.delete(previous)).pipe(
            Effect.andThen(Deferred.succeed(previous, undefined)),
          )
        : Effect.void;
    }).pipe(
      Effect.andThen(Queue.take(queue)),
      Effect.flatMap(
        Envelope.$match({
          Event: ({ event, consumed }): Effect.Effect<EngineEvent, EngineError | Cause.Done> =>
            Effect.sync(() => {
              pulled = consumed;

              return event;
            }),
          End: () => Cause.done(),
          Failure: ({ error }) => Effect.fail(error),
        }),
      ),
    );

    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        const running = turn;

        closed = true;

        if (!running) return;
        interruption.abort();

        for (const consumed of unconsumed) yield* Deferred.interrupt(consumed);
        for (const decision of approvals.values())
          yield* Deferred.succeed(decision, closedApproval);

        yield* Effect.promise(() => running);
      }),
    );

    return {
      events: Stream.fromEffectRepeat(pull),
      startTurn: (turnInput) =>
        Effect.suspend(() => {
          if (turn)
            return Effect.fail(
              new EngineProtocolError({ message: "Claude Code runs one turn per session." }),
            );

          return Queue.offer(queue, Envelope.Event({ event: { type: "turn.started" } })).pipe(
            Effect.andThen(
              Effect.sync(() => {
                turn = start(turnInput);
              }),
            ),
          );
        }),
      interrupt: (reason) => Effect.sync(() => interruption.abort(reason)),
      respond: (requestId, response) =>
        Effect.exit(response).pipe(
          Effect.flatMap((exit) => {
            const decision = approvals.get(requestId);

            return decision ? Deferred.done(decision, exit) : Effect.void;
          }),
          Effect.asVoid,
        ),
      resumeToken: Ref.get(resumeToken),
    };
  });
