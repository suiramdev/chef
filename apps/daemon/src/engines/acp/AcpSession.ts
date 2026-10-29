import {
  methods,
  type ContentBlock,
  type NewSessionRequest,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type StopReason,
} from "@agentclientprotocol/sdk";
import {
  Cause,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Option,
  Queue,
  Ref,
  type Scope,
  Stream,
} from "effect";

import type { AgentApprovalDecision } from "../../agents";
import { runPromise } from "../../errors";
import {
  EngineProtocolError,
  EngineTurnFailed,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
  type ResumeToken,
  type TurnInput,
} from "../Engine";
import { EngineOptionUnsupported } from "../EngineOptions";
import { makeEngineProcessGroup } from "../EngineProcess";
import { connectAgent, initialize, request } from "./AcpConnection";
import { acpModelCatalog, selectAcpModel, type AcpSessionModels } from "./AcpModels";
import type { AcpPreset } from "./AcpPresets";
import {
  approvalRequest,
  cancelledPermission,
  initialAcpTurnState,
  mapSessionUpdate,
  permissionResponse,
} from "./AcpUpdates";

const handshakeTimeout = Duration.seconds(30);
// SAFETY: an agent may still be saving its session when Chef is done with it; end of input lets it exit on its own before the tree is killed.
const closeGrace = Duration.seconds(2);
// SAFETY: session/cancel lets the agent settle and save its session; one that ignores it is killed after this grace so an interrupt always ends the turn.
export const cancelGrace = Duration.seconds(5);

const closedApproval: AgentApprovalDecision = {
  decision: "deny",
  message: "This request was interrupted.",
  interrupt: true,
};

const stopFailures: Partial<Record<StopReason, string>> = {
  cancelled: "cancelled the turn",
  max_tokens: "stopped at its token limit",
  max_turn_requests: "stopped at its turn request limit",
  refusal: "refused to continue",
};

function unsupportedOption(input: OpenSessionInput): string | undefined {
  if (input.schema) return "structured output";
  if (input.tools) return "tool restrictions";
  if (input.delegate) return "delegation";
  if (input.systemPrompt !== undefined) return "a custom system prompt";

  return undefined;
}

export const openAcpSession =
  (preset: AcpPreset, sessionTimeout: Duration.Duration) =>
  (input: OpenSessionInput): Effect.Effect<EngineSession, EngineError, Scope.Scope> =>
    Effect.gen(function* () {
      const unsupported = unsupportedOption(input);

      if (unsupported)
        return yield* new EngineProtocolError({
          message: `${preset.displayName} over ACP doesn't support ${unsupported}.`,
        });

      const resume = Option.getOrUndefined(input.resume);

      if (resume && resume.engine !== preset.id)
        return yield* new EngineProtocolError({
          message: `${preset.displayName} can't resume a ${resume.engine} session.`,
        });

      const scope = yield* Effect.scope;
      const queue = yield* Queue.unbounded<EngineEvent, EngineError | Cause.Done>();
      const resumeToken = yield* Ref.make<Option.Option<ResumeToken>>(input.resume);
      const processes = yield* makeEngineProcessGroup;
      const interruption = new AbortController();
      // SAFETY: bun 1.3.x stores AbortSignal.reason without a GC write barrier, so a collection after Stop can free it and the signal then reads undefined; keep our own strong reference so Stop's message stays stable.
      let interruptReason: Error | undefined;
      const interrupted = (): Error => interruptReason ?? new Error("The turn was interrupted.");

      const approvals = new Map<string, Deferred.Deferred<AgentApprovalDecision, unknown>>();
      let state = initialAcpTurnState;
      let sessionId: string | undefined;
      let active = false;
      let started = false;
      let requests = 0;
      let reaper: Fiber.Fiber<void> | undefined;

      const ask = (params: RequestPermissionRequest, signal: AbortSignal) => {
        const requestId = String(++requests);

        return Effect.gen(function* () {
          if (!active || params.sessionId !== sessionId || interruption.signal.aborted)
            return cancelledPermission;

          const decision = yield* Deferred.make<AgentApprovalDecision, unknown>();
          const cancel = () => Deferred.doneUnsafe(decision, Effect.succeed(closedApproval));
          const mapped = approvalRequest(
            state,
            params,
            AbortSignal.any([signal, interruption.signal]),
          );

          state = mapped.state;
          approvals.set(requestId, decision);
          signal.addEventListener("abort", cancel, { once: true });
          Queue.offerAllUnsafe(queue, [
            ...mapped.events,
            { type: "approval.requested", requestId, request: mapped.request },
          ]);

          const exit = yield* Effect.exit(Deferred.await(decision));
          signal.removeEventListener("abort", cancel);

          return Exit.isSuccess(exit)
            ? permissionResponse(params.options, exit.value)
            : cancelledPermission;
        }).pipe(Effect.ensuring(Effect.sync(() => approvals.delete(requestId))));
      };

      const agent = connectAgent(
        processes,
        preset,
        {
          command: input.executable,
          args: [...preset.args, ...input.launchArguments],
          cwd: input.workspace.cwd,
          environment: input.environment,
        },
        {
          update: (params) => {
            if (!active || sessionId === undefined) return;

            const mapped = mapSessionUpdate(state, sessionId, params);
            state = mapped.state;
            Queue.offerAllUnsafe(queue, mapped.events);
          },
          permission: (params, signal): Promise<RequestPermissionResponse> =>
            runPromise(ask(params, signal)),
        },
      );

      const closeApprovals = () => {
        for (const decision of approvals.values())
          Deferred.doneUnsafe(decision, Effect.succeed(closedApproval));
      };

      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          interruption.abort();
          closeApprovals();

          if (reaper) yield* Fiber.interrupt(reaper);
          agent.connection.close();
          agent.engine.child.stdin.end();
          yield* Effect.timeoutOption(agent.engine.exit, closeGrace);
          yield* Effect.orDie(processes.terminate);
        }),
      );

      const handshake = yield* initialize(agent, handshakeTimeout);
      const capabilities = handshake.agentCapabilities;

      if (resume && capabilities?.loadSession !== true)
        return yield* new EngineProtocolError({
          message: `${preset.displayName} can't resume a session: it doesn't advertise session/load.`,
        });

      const directories =
        capabilities?.sessionCapabilities?.additionalDirectories &&
        input.workspace.additionalDirectories.length
          ? { additionalDirectories: input.workspace.additionalDirectories }
          : {};

      const workspace: NewSessionRequest = {
        cwd: input.workspace.cwd,
        mcpServers: [],
        ...directories,
      };

      const [session, opened] = yield* (
        resume
          ? request(agent, () =>
              agent.connection.agent.request(methods.agent.session.load, {
                ...workspace,
                sessionId: resume.value,
              }),
            ).pipe(Effect.map((response): [string, AcpSessionModels] => [resume.value, response]))
          : request(agent, () =>
              agent.connection.agent.request(methods.agent.session.new, workspace),
            ).pipe(
              Effect.map((response): [string, AcpSessionModels] => [response.sessionId, response]),
            )
      ).pipe(
        Effect.mapError(
          (error) =>
            new EngineProtocolError({
              message: `${preset.displayName} couldn't ${resume ? "resume" : "open"} a session. ${error.message}`,
            }),
        ),
        // SAFETY: a silent agent would hold the opening forever; the scope's finalizer kills it once this fails.
        Effect.timeoutOrElse({
          duration: sessionTimeout,
          orElse: () =>
            Effect.fail(
              new EngineProtocolError({
                message: `${preset.displayName} didn't ${resume ? "resume" : "open"} a session within ${Duration.format(sessionTimeout)}.`,
              }),
            ),
        }),
      );

      sessionId = session;

      if (input.options.model !== null)
        yield* selectAcpModel(agent, session, acpModelCatalog(opened), input.options.model).pipe(
          Effect.mapError((error) =>
            error instanceof EngineOptionUnsupported
              ? error
              : new EngineProtocolError({ message: error.message }),
          ),
        );

      const prompt = ({ prompt: text, images = [] }: TurnInput): ContentBlock[] => [
        ...images.map((image): ContentBlock => ({
          type: "image",
          mimeType: image.mediaType,
          data: image.base64,
        })),
        { type: "text", text },
      ];

      const runTurn = (turn: TurnInput) =>
        Effect.gen(function* () {
          if (interruption.signal.aborted) return yield* Effect.fail(interrupted());

          const token: ResumeToken = {
            engine: preset.id,
            value: session,
            cwd: input.workspace.cwd,
          };

          yield* Ref.set(resumeToken, Option.some(token));
          active = true;
          Queue.offerAllUnsafe(queue, [
            { type: "generation.started", sessionId: session },
            { type: "session.ready", resumeToken: token },
          ]);

          const response = yield* request(agent, () =>
            agent.connection.agent.request(methods.agent.session.prompt, {
              sessionId: session,
              prompt: prompt(turn),
            }),
          ).pipe(Effect.mapError((error) => (interruption.signal.aborted ? interrupted() : error)));

          if (interruption.signal.aborted) return yield* Effect.fail(interrupted());

          const failure = stopFailures[response.stopReason];

          if (failure) return yield* Effect.fail(new Error(`${preset.displayName} ${failure}.`));
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              active = false;
              closeApprovals();
            }),
          ),
          Effect.matchEffect({
            onFailure: (cause) => Queue.fail(queue, new EngineTurnFailed({ cause })),
            onSuccess: () =>
              Queue.offer(queue, { type: "turn.completed", structuredOutput: undefined }).pipe(
                Effect.andThen(Queue.end(queue)),
              ),
          }),
        );

      const cancelTurn = () => {
        closeApprovals();

        if (!active) return;

        void agent.connection.agent
          .notify(methods.agent.session.cancel, { sessionId: session })
          .catch(() => undefined);

        reaper = Effect.runFork(
          Effect.sleep(cancelGrace).pipe(Effect.andThen(Effect.ignore(processes.terminate))),
        );
      };

      return {
        events: Stream.fromQueue(queue),
        startTurn: (turn) =>
          Effect.suspend(() => {
            if (started)
              return Effect.fail(
                new EngineProtocolError({
                  message: `${preset.displayName} runs one turn per session.`,
                }),
              );

            if (turn.images?.length && capabilities?.promptCapabilities?.image !== true)
              return Effect.fail(
                new EngineProtocolError({
                  message: `${preset.displayName} doesn't accept images.`,
                }),
              );

            started = true;

            return Queue.offer(queue, { type: "turn.started" }).pipe(
              Effect.andThen(Effect.forkIn(runTurn(turn), scope)),
              Effect.asVoid,
            );
          }),
        interrupt: (reason) =>
          Effect.sync(() => {
            if (interruption.signal.aborted) return;

            interruptReason = reason;
            interruption.abort(reason);
            cancelTurn();
          }),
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
